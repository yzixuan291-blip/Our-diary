-- ============================================================
-- 情侣日记 Love Diary · Supabase 一键初始化脚本
-- 使用方式:登录 supabase.com → 打开你的项目 → SQL Editor
-- → 把本文件全部内容粘贴进去 → Run
-- 执行完成后,按下方第 4 步绑定你与伴侣的账号
-- ============================================================

-- ---------- 1. profiles 表(用户资料,注册时自动创建) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  partner_id  uuid references auth.users(id) on delete set null,
  nickname    text,
  created_at  timestamptz not null default now()
);

-- 注册新用户时自动写入一条 profile(昵称默认取邮箱前缀)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname)
  values (new.id, split_part(new.email, '@', 1));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 2. entries 日记表 ----------
create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  entry_date  date not null default current_date,
  title       text,
  content     text not null,
  images      text[] not null default '{}',
  visibility  text not null default 'private' check (visibility in ('private','shared')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists entries_user_id_idx on public.entries (user_id);
create index if not exists entries_date_idx   on public.entries (entry_date desc);

-- ---------- 3. 行级安全(RLS) ----------
alter table public.profiles enable row level security;
alter table public.entries  enable row level security;

-- 3.1 profiles:自己和伴侣可读;仅自己能改自己的昵称
drop policy if exists "profiles_select"      on public.profiles;
drop policy if exists "profiles_update_own"  on public.profiles;
drop policy if exists "profiles_insert_own"  on public.profiles;

create policy "profiles_select" on public.profiles
  for select using (
    id = auth.uid()
    or id = (select partner_id from public.profiles where id = auth.uid())
  );

create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());

-- 3.2 entries 核心权限模型:
--   - 谁能写:只有创建者自己(user_id = 当前登录用户)
--   - 谁能读:自己的全部记录;或对方标记为 shared 且创建者的 partner 是当前用户
--   - 谁能改/删:只有创建者
drop policy if exists "entries_insert_own"  on public.entries;
drop policy if exists "entries_select"      on public.entries;
drop policy if exists "entries_update_own"  on public.entries;
drop policy if exists "entries_delete_own"  on public.entries;

create policy "entries_insert_own" on public.entries
  for insert with check (user_id = auth.uid());

create policy "entries_select" on public.entries
  for select using (
    user_id = auth.uid()
    or (
      visibility = 'shared'
      and exists (
        select 1 from public.profiles p
        where p.id = user_id and p.partner_id = auth.uid()
      )
    )
  );

create policy "entries_update_own" on public.entries
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "entries_delete_own" on public.entries
  for delete using (user_id = auth.uid());

-- ---------- 4. 图片存储桶(公开可读,上传需登录) ----------
insert into storage.buckets (id, name, public)
values ('diary-images', 'diary-images', true)
on conflict (id) do nothing;

drop policy if exists "diary_images_insert" on storage.objects;
drop policy if exists "diary_images_update" on storage.objects;
drop policy if exists "diary_images_select" on storage.objects;

create policy "diary_images_insert" on storage.objects
  for insert with check (
    bucket_id = 'diary-images' and auth.role() = 'authenticated'
  );

create policy "diary_images_update" on storage.objects
  for update using (
    bucket_id = 'diary-images' and auth.role() = 'authenticated'
  );

create policy "diary_images_select" on storage.objects
  for select using (
    bucket_id = 'diary-images' and auth.role() = 'authenticated'
  );

-- ============================================================
-- 5. 绑定伴侣(重要,必须执行)
-- 先到 Authentication → Users 里查到两个账号的 uid(下称 A、B)
-- 然后去掉下面注释、把 <A的uid> / <B的uid> 替换为真实值后执行:
--
--   update public.profiles set partner_id = '<B的uid>' where id = '<A的uid>';
--   update public.profiles set partner_id = '<A的uid>' where id = '<B的uid>';
--
-- 也可以在 SQL Editor 里用这句直接查 uid:
--   select id, email from auth.users;
-- ============================================================
