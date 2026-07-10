-- 1. EXTENSIONS
create extension if not exists "uuid-ossp";

-- 2. ENUMS
create type user_role as enum ('admin', 'affiliate');
create type order_status as enum ('pending', 'paid', 'canceled', 'refunded');
create type payout_status as enum ('pending', 'paid', 'rejected');

-- 3. TABLES

-- Profiles (extends auth.users)
create table public.profiles (
  id uuid references auth.users(id) on delete cascade primary key,
  role user_role not null default 'affiliate',
  full_name text,
  created_at timestamptz default now()
);

-- Affiliates (Influencers)
create table public.affiliates (
  id uuid references public.profiles(id) on delete cascade primary key,
  instagram_handle text unique not null,
  referral_code text unique not null,
  commission_rate numeric not null default 0.15, -- 15% default
  pix_key text,
  virtual_balance numeric not null default 0, -- Display cache only
  verified boolean not null default false, -- Requires admin approval
  created_at timestamptz default now()
);

-- Orders
create table public.orders (
  id uuid default uuid_generate_v4() primary key,
  customer_name text,
  customer_email text,
  customer_cpf text,
  customer_phone text,
  shipping_zip text,
  shipping_address text,
  shipping_complement text,
  shipping_neighborhood text,
  shipping_city text,
  shipping_state text,
  total_amount numeric not null,
  status order_status not null default 'pending',
  status_detail text,
  payment_method text,
  installments integer,
  description text,
  affiliate_id uuid references public.affiliates(id) on delete set null,
  commission_earned numeric not null default 0,
  payment_id text,
  engrave_name text,
  engrave_photo_url text,
  created_at timestamptz default now(),
  paid_at timestamptz
);

-- Payouts
create table public.payouts (
  id uuid default uuid_generate_v4() primary key,
  affiliate_id uuid references public.affiliates(id) on delete restrict not null,
  amount numeric not null,
  status payout_status not null default 'pending',
  receipt_url text,
  created_at timestamptz default now(),
  paid_at timestamptz
);

-- Admin Actions (Audit Log)
create table public.admin_actions (
  id uuid default uuid_generate_v4() primary key,
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb,
  created_at timestamptz default now()
);

-- 4. ROW LEVEL SECURITY (RLS)

alter table public.profiles enable row level security;
alter table public.affiliates enable row level security;
alter table public.orders enable row level security;
alter table public.payouts enable row level security;
alter table public.admin_actions enable row level security;

-- Profiles Policies
create policy "Anyone can view profiles" on public.profiles for select using (
  true
);
create policy "Users can update own profile" on public.profiles for update using (
  auth.uid() = id
);
create policy "Admins can update all profiles" on public.profiles for update using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);

-- Affiliates Policies
create policy "Admins can manage all affiliates" on public.affiliates for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
create policy "Affiliates can view own data" on public.affiliates for select using (
  auth.uid() = id
);
create policy "Affiliates can update own data" on public.affiliates for update using (
  auth.uid() = id
);

-- Orders Policies
create policy "Admins can manage all orders" on public.orders for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
create policy "Affiliates can view own orders" on public.orders for select using (
  auth.uid() = affiliate_id
);

-- Payouts Policies
create policy "Admins can manage all payouts" on public.payouts for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
create policy "Affiliates can view own payouts" on public.payouts for select using (
  auth.uid() = affiliate_id
);

-- Admin Actions Policies
create policy "Admins can view admin actions" on public.admin_actions for select using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);

-- 5. FUNCTIONS & TRIGGERS

-- 5.1 Handle new user signup (Trigger)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  -- Create profile
  insert into public.profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data->>'full_name', 'affiliate');
  
  -- Create affiliate record with generated ref code
  insert into public.affiliates (id, instagram_handle, referral_code)
  values (
    new.id, 
    new.raw_user_meta_data->>'instagram_handle',
    coalesce(new.raw_user_meta_data->>'instagram_handle', split_part(new.email, '@', 1)) || '_' || floor(random() * 1000)::text
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 5.2 Idempotent Order Update (Webhook safety & Virtual Balance)
create or replace function public.process_order_status_change()
returns trigger language plpgsql as $$
begin
  if old.status is distinct from 'paid' and new.status = 'paid' then
    -- Credit to virtual balance
    update public.affiliates
    set virtual_balance = virtual_balance + new.commission_earned
    where id = new.affiliate_id;
    
    new.paid_at = now();
  end if;

  if old.status = 'paid' and new.status in ('refunded', 'canceled') then
    -- Debit from virtual balance (Reverse)
    update public.affiliates
    set virtual_balance = virtual_balance - old.commission_earned
    where id = old.affiliate_id;
  end if;

  return new;
end;
$$;

create trigger trg_order_status_change
  before update on public.orders
  for each row execute procedure public.process_order_status_change();

-- 5.3 Audit Triggers
create or replace function log_affiliate_changes()
returns trigger language plpgsql security definer as $$
declare
  v_admin_id uuid;
  v_details jsonb;
begin
  v_admin_id := auth.uid();
  
  if old.commission_rate is distinct from new.commission_rate then
    v_details := jsonb_build_object('field', 'commission_rate', 'old', old.commission_rate, 'new', new.commission_rate, 'affiliate_id', new.id);
    insert into public.admin_actions(admin_id, action, details) values (v_admin_id, 'change_commission_rate', v_details);
  end if;

  if old.verified is false and new.verified is true then
    v_details := jsonb_build_object('field', 'verified', 'affiliate_id', new.id);
    insert into public.admin_actions(admin_id, action, details) values (v_admin_id, 'approve_affiliate', v_details);
  end if;

  return new;
end;
$$;

create trigger trg_audit_affiliate_changes
  after update on public.affiliates
  for each row execute procedure log_affiliate_changes();

create or replace function log_payout_changes()
returns trigger language plpgsql security definer as $$
declare
  v_admin_id uuid;
  v_details jsonb;
begin
  v_admin_id := auth.uid();
  
  if old.status is distinct from new.status and new.status != 'pending' then
    v_details := jsonb_build_object('payout_id', new.id, 'affiliate_id', new.affiliate_id, 'old_status', old.status, 'new_status', new.status);
    insert into public.admin_actions(admin_id, action, details) values (v_admin_id, 'process_payout', v_details);
  end if;

  return new;
end;
$$;

create trigger trg_audit_payout_changes
  after update on public.payouts
  for each row execute procedure log_payout_changes();

-- 5.4 The Payout Request RPC (Atomic, Real Cooldown)
create or replace function request_payout(p_amount numeric)
returns public.payouts
language plpgsql
security definer
as $$
declare
  v_affiliate_id uuid;
  v_disponivel numeric;
  v_ultimo_saque timestamptz;
  v_verified boolean;
  v_payout public.payouts;
begin
  -- Get the current authenticated user's ID
  v_affiliate_id := auth.uid();
  if v_affiliate_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Lock the row
  select verified into v_verified
    from public.affiliates where id = v_affiliate_id for update;

  if not v_verified then
    raise exception 'Conta ainda não aprovada pelo admin';
  end if;

  -- Calculate real matured balance - 7 days cooldown
  select coalesce(sum(o.commission_earned), 0)
       - coalesce((select sum(amount) from public.payouts
                    where affiliate_id = v_affiliate_id
                      and status in ('pending', 'paid')), 0)
    into v_disponivel
    from public.orders o
   where o.affiliate_id = v_affiliate_id
     and o.status = 'paid'
     and o.paid_at <= now() - interval '7 days';

  if p_amount < 100 or p_amount > v_disponivel then
    raise exception 'Valor mínimo de R$ 100 ou saldo disponível insuficiente';
  end if;

  -- Check frequency rule (1 per week)
  select max(created_at) into v_ultimo_saque
    from public.payouts where affiliate_id = v_affiliate_id;

  if v_ultimo_saque is not null and v_ultimo_saque > now() - interval '7 days' then
    raise exception 'Já existe saque solicitado nos últimos 7 dias';
  end if;

  -- Insert payout request
  insert into public.payouts (affiliate_id, amount, status)
  values (v_affiliate_id, p_amount, 'pending')
  returning * into v_payout;

  return v_payout;
end;
$$;

-- 8. SECURITY TRIGGERS (Column-level protection)
create or replace function public.protect_affiliate_fields()
returns trigger language plpgsql security definer as $$
begin
  -- Se quem está atualizando não for um admin, force os campos sensíveis a continuarem os mesmos
  if (select role from public.profiles where id = auth.uid()) != 'admin' then
    new.virtual_balance = old.virtual_balance;
    new.commission_rate = old.commission_rate;
    new.verified = old.verified;
    new.referral_code = old.referral_code;
  end if;
  return new;
end;
$$;

create trigger enforce_affiliate_protection
  before update on public.affiliates
  for each row
  execute function public.protect_affiliate_fields();

-- 9. SECURITY TRIGGERS (Role Escalation Protection)
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer as $$
begin
  -- Previne que um usuário comum eleve seus próprios privilégios para admin
  if old.role != 'admin' then
    new.role = old.role;
  end if;
  return new;
end;
$$;

create trigger enforce_profile_protection
  before update on public.profiles
  for each row
  execute function public.protect_profile_fields();

-- 10. CMS & DYNAMIC STORE
create table public.products (
  id serial primary key,
  name text not null,
  price numeric not null,
  old_price numeric,
  technical_details text,
  discount text,
  rating numeric(3,1),
  reviews_count integer default 0,
  is_highlight boolean default false,
  active boolean default true,
  variants jsonb default '[]'::jsonb,
  created_at timestamptz default now()
);

create table public.product_images (
  id uuid default uuid_generate_v4() primary key,
  product_id integer references public.products(id) on delete cascade,
  image_url text not null,
  is_cover boolean default false,
  display_order integer default 0,
  created_at timestamptz default now()
);

create table public.site_settings (
  id integer primary key default 1,
  guarantee_text text,
  support_email text,
  whatsapp_number text,
  updated_at timestamptz default now()
);

-- RLS
alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.site_settings enable row level security;

-- Public can view active products and images
create policy "Public can view active products" on public.products for select using (active = true);
create policy "Public can view product images" on public.product_images for select using (true);
create policy "Public can view site settings" on public.site_settings for select using (true);

-- Admins can manage everything
create policy "Admins manage products" on public.products for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
create policy "Admins manage product images" on public.product_images for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
create policy "Admins manage site settings" on public.site_settings for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);

-- Note: You also need to create a storage bucket named 'product-images' in your Supabase Dashboard
-- and set it to "Public". The policies below will allow Admins to manage the files.

-- Allow public access to view images
create policy "Public Access" 
on storage.objects for select 
using ( bucket_id = 'product-images' );

-- Allow admins to insert images
create policy "Admins Insert Images" 
on storage.objects for insert 
with check (
    bucket_id = 'product-images' 
    and (auth.uid() in (select id from public.profiles where role = 'admin'))
);

-- Allow admins to update images
create policy "Admins Update Images" 
on storage.objects for update 
using (
    bucket_id = 'product-images' 
    and (auth.uid() in (select id from public.profiles where role = 'admin'))
);

-- Allow admins to delete images
create policy "Admins Delete Images" 
on storage.objects for delete 
using (
    bucket_id = 'product-images' 
    and (auth.uid() in (select id from public.profiles where role = 'admin'))
);

-- 11. PRODUCT REVIEWS
create table public.product_reviews (
  id uuid default uuid_generate_v4() primary key,
  product_id integer references public.products(id) on delete cascade not null,
  reviewer_name text not null,
  review_text text not null,
  rating integer not null check (rating >= 1 and rating <= 5),
  created_at timestamptz default now()
);

alter table public.product_reviews enable row level security;

create policy "Public can view product reviews" on public.product_reviews for select using (true);
create policy "Admins can manage product reviews" on public.product_reviews for all using (
  auth.uid() in (select id from public.profiles where role = 'admin')
);
