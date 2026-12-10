-- Estrutura completa do banco do Fluxo (Supabase), lida do banco em 30/11/2026 e atualizada em 10/12/2026.
--
-- Serve para recriar o banco do zero num projeto novo do Supabase: rode este arquivo inteiro no
-- SQL Editor de um projeto vazio. Ele não tem dados nem senhas. Depois:
--   1. crie os usuários (Authentication › Users) e marque o admin:
--      insert into privado.admins (user_id) select id from auth.users where email = 'diogo@fluxo.com';
--   2. coloque os dados de volta a partir do arquivo de backup baixado na área Admin.
--
-- Sempre que o banco mudar, este arquivo é atualizado junto.

set check_function_bodies = off;
set search_path = public, extensions;

/* ---------- Extensões e schemas ---------- */

create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_stat_statements with schema extensions;

create schema if not exists privado;
grant usage on schema privado to authenticated;

/* ---------- Tabelas ---------- */

create table if not exists public.apontamentos (
  id text not null,
  lote text not null,
  setor text not null,
  etapa integer,
  data date not null,
  inicio text,
  fim text,
  horas numeric,
  pausas jsonb,
  usado numeric not null,
  obtido numeric,
  separacao jsonb,
  continua jsonb,
  voltou_para_fila numeric,
  destino text,
  po numeric,
  lixo numeric,
  contaminado numeric,
  operador text,
  obs text,
  importado boolean,
  criado_por uuid default auth.uid(),
  criado_em timestamp with time zone default now() not null,
  perdas jsonb,
  bags jsonb,
  processo text
);

create table if not exists public.auditoria (
  id bigint generated always as identity not null,
  quando timestamp with time zone default now() not null,
  usuario uuid,
  nome text,
  papel text,
  tabela text not null,
  acao text not null,
  chave text,
  antes jsonb,
  depois jsonb
);

create table if not exists public.clientes (
  nome text not null,
  ativo boolean default true not null
);

create table if not exists public.cores (
  nome text not null,
  ativo boolean default true not null
);

create table if not exists public.crm_atividades (
  id uuid not null,
  tipo text default 'tarefa'::text not null,
  titulo text not null,
  descricao text,
  vencimento date,
  concluida boolean default false not null,
  concluida_em date,
  empresa_id uuid,
  negocio_id uuid,
  lote text,
  quantidade_kg numeric,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.crm_contatos (
  id uuid not null,
  empresa_id uuid not null,
  nome text not null,
  cargo text,
  email text,
  telefone text,
  principal boolean default false not null
);

create table if not exists public.crm_empresas (
  id uuid not null,
  nome text not null,
  cnpj text,
  segmento text,
  porte text,
  relacao text,
  situacao text default 'lead'::text not null,
  cidade text,
  uf text,
  telefone text,
  email text,
  site text,
  origem text,
  materiais text[] default '{}'::text[] not null,
  volume_mensal_kg numeric,
  cliente_planta text,
  observacoes text,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.crm_etapas (
  id text not null,
  nome text not null,
  ordem integer not null,
  probabilidade integer default 10 not null,
  ativo boolean default true not null
);

create table if not exists public.crm_negocios (
  id uuid not null,
  titulo text not null,
  empresa_id uuid not null,
  contato_id uuid,
  etapa_id text not null,
  tipo text default 'venda'::text not null,
  material text,
  quantidade_kg numeric,
  preco_kg numeric,
  recorrencia text default 'unica'::text not null,
  previsao date,
  situacao text default 'aberto'::text not null,
  motivo_perda text,
  fechado_em date,
  observacoes text,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.devolucoes (
  id text not null,
  lote text not null,
  bag integer not null,
  peso numeric not null,
  motivo text,
  nf text,
  data date default CURRENT_DATE not null,
  responsavel text,
  obs text,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.envios (
  id text not null,
  lote text not null,
  data date not null,
  cliente text,
  nf text,
  responsavel text,
  peso numeric not null,
  criado_por uuid default auth.uid(),
  criado_em timestamp with time zone default now() not null,
  bags jsonb
);

create table if not exists public.ensaques (
  id text not null,
  lote text not null,
  data date default CURRENT_DATE not null,
  bags integer[] not null,
  materiais text[] not null,
  rota text[],
  rotas jsonb,
  peso_original numeric,
  responsavel text,
  obs text,
  criado_por uuid default auth.uid(),
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.erros_app (
  id bigint generated always as identity not null,
  quando timestamp with time zone default now() not null,
  usuario uuid default auth.uid(),
  nome text,
  mensagem text,
  detalhe text,
  tela text
);

create table if not exists public.lotes (
  lote text not null,
  data date not null,
  cliente text,
  materiais text[] default '{}'::text[] not null,
  nf numeric,
  compra text,
  tipo text,
  embalagem text,
  cor text,
  conferente text,
  bags integer[] default '{}'::integer[] not null,
  peso_entrada integer,
  peso_nf integer,
  peso_do_quadro boolean,
  status text,
  setor text,
  galpao text,
  rota text[],
  rota_log jsonb,
  origem jsonb,
  inicial text,
  novo boolean,
  importado boolean,
  molhado boolean,
  obs text,
  criado_por uuid default auth.uid(),
  criado_em timestamp with time zone default now() not null,
  bags_materiais text[],
  bags_rotas jsonb
);

create table if not exists public.maquinas (
  nome text not null,
  ativo boolean default true not null,
  galpao text,
  capacidade integer,
  setor text
);

create table if not exists public.materiais (
  nome text not null,
  ativo boolean default true not null
);

create table if not exists public.misturas (
  id text not null,
  lote text not null,
  data date not null,
  material text,
  destino text,
  obs text,
  itens jsonb default '[]'::jsonb not null
);

create table if not exists public.motivos_devolucao (
  nome text not null,
  ativo boolean default true not null,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.operadores (
  nome text not null,
  ativo boolean default true not null
);

create table if not exists public.ordens (
  id text not null,
  atualizado text,
  cliente text,
  material text,
  quantidade numeric,
  tipo text,
  status text,
  setor text,
  galpao text,
  lote text
);

create table if not exists public.perfis (
  id uuid not null,
  nome text not null,
  email text,
  papel text,
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.processos_abertos (
  id text not null,
  lote text not null,
  etapa integer not null,
  setor text not null,
  usado numeric not null,
  operador text,
  inicio timestamp with time zone default now() not null,
  pausas jsonb default '[]'::jsonb not null,
  bags jsonb
);

create table if not exists public.rotas (
  id text not null,
  nome text not null,
  palavras text[] default '{}'::text[] not null,
  materiais text[] default '{}'::text[] not null,
  etapas text[] default '{}'::text[] not null,
  ativo boolean default true not null,
  tipo text
);

create table if not exists public.transferencias (
  id text not null,
  de_lote text not null,
  de_bag integer not null,
  para_lote text not null,
  peso numeric not null,
  material text,
  rota text[],
  processo text,
  data date default CURRENT_DATE not null,
  responsavel text,
  criado_por uuid default auth.uid(),
  criado_em timestamp with time zone default now() not null
);

create table if not exists public.tipos_perda (
  nome text not null,
  ativo boolean default true not null,
  criado_em timestamp with time zone default now() not null
);

create table if not exists privado.admins (
  user_id uuid not null
);

/* ---------- Chaves e restrições ---------- */

alter table public.apontamentos add constraint apontamentos_usado_check CHECK ((usado >= (0)::numeric));
alter table public.apontamentos add constraint apontamentos_pkey PRIMARY KEY (id);
alter table public.auditoria add constraint auditoria_pkey PRIMARY KEY (id);
alter table public.clientes add constraint clientes_pkey PRIMARY KEY (nome);
alter table public.cores add constraint cores_pkey PRIMARY KEY (nome);
alter table public.crm_atividades add constraint crm_atividades_quantidade_kg_check CHECK (((quantidade_kg IS NULL) OR (quantidade_kg >= (0)::numeric)));
alter table public.crm_atividades add constraint crm_atividades_tipo_check CHECK ((tipo = ANY (ARRAY['ligacao'::text, 'email'::text, 'whatsapp'::text, 'visita'::text, 'reuniao'::text, 'amostra'::text, 'proposta'::text, 'tarefa'::text, 'nota'::text])));
alter table public.crm_atividades add constraint crm_atividades_pkey PRIMARY KEY (id);
alter table public.crm_contatos add constraint crm_contatos_pkey PRIMARY KEY (id);
alter table public.crm_empresas add constraint crm_empresas_relacao_check CHECK ((relacao = ANY (ARRAY['comprador'::text, 'fornecedor'::text, 'beneficiamento'::text, 'ambos'::text])));
alter table public.crm_empresas add constraint crm_empresas_situacao_check CHECK ((situacao = ANY (ARRAY['lead'::text, 'qualificada'::text, 'cliente'::text, 'inativa'::text])));
alter table public.crm_empresas add constraint crm_empresas_volume_mensal_kg_check CHECK (((volume_mensal_kg IS NULL) OR (volume_mensal_kg >= (0)::numeric)));
alter table public.crm_empresas add constraint crm_empresas_pkey PRIMARY KEY (id);
alter table public.crm_etapas add constraint crm_etapas_probabilidade_check CHECK (((probabilidade >= 0) AND (probabilidade <= 100)));
alter table public.crm_etapas add constraint crm_etapas_pkey PRIMARY KEY (id);
alter table public.crm_negocios add constraint crm_negocios_preco_kg_check CHECK (((preco_kg IS NULL) OR (preco_kg >= (0)::numeric)));
alter table public.crm_negocios add constraint crm_negocios_quantidade_kg_check CHECK (((quantidade_kg IS NULL) OR (quantidade_kg >= (0)::numeric)));
alter table public.crm_negocios add constraint crm_negocios_recorrencia_check CHECK ((recorrencia = ANY (ARRAY['unica'::text, 'mensal'::text])));
alter table public.crm_negocios add constraint crm_negocios_situacao_check CHECK ((situacao = ANY (ARRAY['aberto'::text, 'ganho'::text, 'perdido'::text])));
alter table public.crm_negocios add constraint crm_negocios_tipo_check CHECK ((tipo = ANY (ARRAY['venda'::text, 'compra'::text, 'beneficiamento'::text])));
alter table public.crm_negocios add constraint crm_negocios_pkey PRIMARY KEY (id);
alter table public.devolucoes add constraint devolucoes_bag_check CHECK ((bag >= 0));
alter table public.devolucoes add constraint devolucoes_peso_check CHECK ((peso > (0)::numeric));
alter table public.devolucoes add constraint devolucoes_pkey PRIMARY KEY (id);
alter table public.devolucoes add constraint devolucoes_lote_bag_key UNIQUE (lote, bag);
alter table public.envios add constraint envios_peso_check CHECK ((peso > (0)::numeric));
alter table public.envios add constraint envios_pkey PRIMARY KEY (id);
alter table public.ensaques add constraint ensaques_bags_check CHECK (((cardinality(bags) > 0) AND (cardinality(bags) = cardinality(materiais))));
alter table public.ensaques add constraint ensaques_pkey PRIMARY KEY (id);
alter table public.ensaques add constraint ensaques_lote_key UNIQUE (lote);
alter table public.erros_app add constraint erros_app_pkey PRIMARY KEY (id);
alter table public.lotes add constraint lotes_pkey PRIMARY KEY (lote);
alter table public.maquinas add constraint maquinas_capacidade_check CHECK (((capacidade IS NULL) OR (capacidade > 0)));
alter table public.maquinas add constraint maquinas_pkey PRIMARY KEY (nome);
alter table public.materiais add constraint materiais_pkey PRIMARY KEY (nome);
alter table public.misturas add constraint misturas_pkey PRIMARY KEY (id);
alter table public.motivos_devolucao add constraint motivos_devolucao_pkey PRIMARY KEY (nome);
alter table public.operadores add constraint operadores_pkey PRIMARY KEY (nome);
alter table public.ordens add constraint ordens_pkey PRIMARY KEY (id);
alter table public.perfis add constraint perfis_papel_check CHECK ((papel = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text, 'producao'::text])));
alter table public.perfis add constraint perfis_pkey PRIMARY KEY (id);
alter table public.processos_abertos add constraint processos_abertos_usado_check CHECK ((usado > (0)::numeric));
alter table public.processos_abertos add constraint processos_abertos_pkey PRIMARY KEY (id);
alter table public.rotas add constraint rotas_pkey PRIMARY KEY (id);
alter table public.tipos_perda add constraint tipos_perda_pkey PRIMARY KEY (nome);
alter table public.transferencias add constraint transferencias_de_bag_check CHECK ((de_bag >= 0));
alter table public.transferencias add constraint transferencias_peso_check CHECK ((peso > (0)::numeric));
alter table public.transferencias add constraint transferencias_lotes_check CHECK ((de_lote <> para_lote));
alter table public.transferencias add constraint transferencias_pkey PRIMARY KEY (id);
alter table public.transferencias add constraint transferencias_de_bag_key UNIQUE (de_lote, de_bag);
alter table privado.admins add constraint admins_pkey PRIMARY KEY (user_id);

-- Ligações entre tabelas
alter table public.apontamentos add constraint apontamentos_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE;
alter table public.crm_atividades add constraint crm_atividades_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.crm_empresas(id) ON DELETE CASCADE;
alter table public.crm_atividades add constraint crm_atividades_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE ON DELETE SET NULL;
alter table public.crm_atividades add constraint crm_atividades_negocio_id_fkey FOREIGN KEY (negocio_id) REFERENCES public.crm_negocios(id) ON DELETE CASCADE;
alter table public.crm_contatos add constraint crm_contatos_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.crm_empresas(id) ON DELETE CASCADE;
alter table public.crm_empresas add constraint crm_empresas_cliente_planta_fkey FOREIGN KEY (cliente_planta) REFERENCES public.clientes(nome) ON UPDATE CASCADE ON DELETE SET NULL;
alter table public.crm_negocios add constraint crm_negocios_contato_id_fkey FOREIGN KEY (contato_id) REFERENCES public.crm_contatos(id) ON DELETE SET NULL;
alter table public.crm_negocios add constraint crm_negocios_empresa_id_fkey FOREIGN KEY (empresa_id) REFERENCES public.crm_empresas(id) ON DELETE CASCADE;
alter table public.crm_negocios add constraint crm_negocios_etapa_id_fkey FOREIGN KEY (etapa_id) REFERENCES public.crm_etapas(id);
alter table public.devolucoes add constraint devolucoes_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE;
alter table public.ensaques add constraint ensaques_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE ON DELETE CASCADE;
alter table public.envios add constraint envios_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE;
alter table public.misturas add constraint misturas_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE;
alter table public.perfis add constraint perfis_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.processos_abertos add constraint processos_abertos_lote_fkey FOREIGN KEY (lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE;
-- O lote de origem de um bag movido pode ser apagado (a transferência fica, o bag continua onde foi);
-- apagar o lote que recebeu o bag apaga a transferência, e o bag volta para a origem.
alter table public.transferencias add constraint transferencias_para_lote_fkey FOREIGN KEY (para_lote) REFERENCES public.lotes(lote) ON UPDATE CASCADE ON DELETE CASCADE;
alter table privado.admins add constraint admins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

/* ---------- Índices ---------- */

CREATE INDEX apontamentos_lote ON public.apontamentos USING btree (lote);
CREATE INDEX auditoria_quando ON public.auditoria USING btree (quando DESC);
CREATE INDEX crm_atividades_empresa ON public.crm_atividades USING btree (empresa_id);
CREATE INDEX crm_atividades_lote ON public.crm_atividades USING btree (lote);
CREATE INDEX crm_atividades_negocio ON public.crm_atividades USING btree (negocio_id);
CREATE INDEX crm_contatos_empresa ON public.crm_contatos USING btree (empresa_id);
CREATE INDEX crm_empresas_cliente_planta ON public.crm_empresas USING btree (cliente_planta);
CREATE UNIQUE INDEX crm_empresas_cnpj ON public.crm_empresas USING btree (cnpj) WHERE ((cnpj IS NOT NULL) AND (cnpj <> ''::text));
CREATE INDEX crm_negocios_contato ON public.crm_negocios USING btree (contato_id);
CREATE INDEX crm_negocios_empresa ON public.crm_negocios USING btree (empresa_id);
CREATE INDEX crm_negocios_etapa ON public.crm_negocios USING btree (etapa_id);
CREATE INDEX devolucoes_lote_idx ON public.devolucoes USING btree (lote);
CREATE INDEX envios_lote ON public.envios USING btree (lote);
CREATE INDEX misturas_lote ON public.misturas USING btree (lote);
CREATE INDEX processos_abertos_lote ON public.processos_abertos USING btree (lote);
CREATE INDEX transferencias_para ON public.transferencias USING btree (para_lote);

/* ---------- Funções ---------- */

-- Papel de quem está logado (gerente, pcp, logistica, producao): base de todas as regras de acesso.
CREATE OR REPLACE FUNCTION privado.meu_papel()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select papel from public.perfis where id = auth.uid()
$function$;

-- Admin: quem está na tabela privado.admins.
CREATE OR REPLACE FUNCTION privado.e_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from privado.admins where user_id = auth.uid())
$function$;

CREATE OR REPLACE FUNCTION privado.eh_admin(alvo uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from privado.admins where user_id = alvo)
$function$;

-- Cada usuário novo ganha um perfil; o primeiro do sistema vira gerente.
CREATE OR REPLACE FUNCTION privado.novo_usuario()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  primeiro boolean;
begin
  lock table public.perfis in exclusive mode;
  select not exists (select 1 from public.perfis) into primeiro;
  insert into public.perfis (id, nome, email, papel)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'nome'), ''), split_part(new.email, '@', 1)),
    new.email,
    case when primeiro then 'gerente' end
  );
  return new;
end;
$function$;

-- O sistema nunca fica sem gerente.
CREATE OR REPLACE FUNCTION privado.proteger_ultimo_gerente()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.papel = 'gerente'
     and (tg_op = 'DELETE' or new.papel is distinct from 'gerente')
     and not exists (select 1 from public.perfis where papel = 'gerente' and id <> old.id) then
    raise exception 'O sistema precisa de pelo menos um gerente.';
  end if;
  return coalesce(new, old);
end;
$function$;

-- Registro de atividade: cada inclusão, alteração e exclusão vai para public.auditoria.
CREATE OR REPLACE FUNCTION privado.registrar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  linha jsonb := coalesce(to_jsonb(new), to_jsonb(old));
  quem record;
begin
  select nome, papel into quem from public.perfis where id = auth.uid();
  insert into public.auditoria (usuario, nome, papel, tabela, acao, chave, antes, depois)
  values (
    auth.uid(), quem.nome, quem.papel, tg_table_name, tg_op,
    coalesce(linha ->> 'id', linha ->> 'lote', linha ->> 'nome'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sou_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select privado.e_admin()
$function$;

CREATE OR REPLACE FUNCTION public.admin_acessos()
 RETURNS TABLE(id uuid, nome text, email text, papel text, admin boolean, ultimo_login timestamp with time zone, ultimo_uso timestamp with time zone, criado_em timestamp with time zone, aparelho text, email_confirmado timestamp with time zone, bloqueado_ate timestamp with time zone, sessoes integer, ip text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not privado.e_admin() then raise exception 'Somente o admin.'; end if;
  return query
    select u.id, p.nome, u.email::text, p.papel, privado.eh_admin(u.id), u.last_sign_in_at,
      greatest(u.last_sign_in_at, (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)),
      u.created_at,
      (select s.user_agent from auth.sessions s where s.user_id = u.id order by s.updated_at desc nulls last limit 1),
      u.email_confirmed_at,
      u.banned_until,
      (select count(*)::integer from auth.sessions s where s.user_id = u.id and (s.not_after is null or s.not_after > now())),
      (select host(s.ip) from auth.sessions s where s.user_id = u.id order by s.updated_at desc nulls last limit 1)
    from auth.users u left join public.perfis p on p.id = u.id
    order by 7 desc nulls last;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_apagar_usuario(alvo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not privado.e_admin() then raise exception 'Somente o admin.'; end if;
  if alvo = auth.uid() then raise exception 'Você não pode apagar o seu próprio usuário.'; end if;
  if privado.eh_admin(alvo) then raise exception 'Não é possível apagar outro admin.'; end if;
  delete from auth.users where id = alvo;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_encerrar_sessoes(alvo uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  if not privado.e_admin() then raise exception 'Somente o admin.'; end if;
  if alvo = auth.uid() then raise exception 'Para sair dos seus aparelhos use o botão Sair.'; end if;
  delete from auth.sessions where user_id = alvo;
  get diagnostics n = row_count;
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  t text;
  n bigint;
  contagens jsonb := '{}'::jsonb;
begin
  if not privado.e_admin() then raise exception 'Somente o admin.'; end if;
  foreach t in array array[
    'lotes', 'apontamentos', 'processos_abertos', 'envios', 'misturas', 'devolucoes', 'ordens', 'rotas', 'maquinas',
    'materiais', 'clientes', 'perfis', 'crm_empresas', 'crm_negocios', 'crm_atividades', 'auditoria', 'erros_app'
  ] loop
    execute format('select count(*) from public.%I', t) into n;
    contagens := contagens || jsonb_build_object(t, n);
  end loop;
  return jsonb_build_object(
    'agora', now(),
    'tamanho', pg_size_pretty(pg_database_size(current_database())),
    'tamanho_bytes', pg_database_size(current_database()),
    'versao', split_part(version(), ' on ', 1),
    'tabelas', contagens
  );
end;
$function$;

grant execute on function public.admin_acessos() to authenticated;
grant execute on function public.admin_apagar_usuario(alvo uuid) to authenticated;
grant execute on function public.admin_encerrar_sessoes(alvo uuid) to authenticated;
grant execute on function public.admin_status() to authenticated;
grant execute on function public.sou_admin() to authenticated;
grant execute on function privado.e_admin() to authenticated;
grant execute on function privado.eh_admin(alvo uuid) to authenticated;
grant execute on function privado.meu_papel() to authenticated;
grant execute on function privado.registrar() to authenticated;

/* ---------- Regras de acesso (RLS) ---------- */

alter table public.apontamentos enable row level security;
alter table public.auditoria enable row level security;
alter table public.clientes enable row level security;
alter table public.cores enable row level security;
alter table public.crm_atividades enable row level security;
alter table public.crm_contatos enable row level security;
alter table public.crm_empresas enable row level security;
alter table public.crm_etapas enable row level security;
alter table public.crm_negocios enable row level security;
alter table public.devolucoes enable row level security;
alter table public.envios enable row level security;
alter table public.ensaques enable row level security;
alter table public.erros_app enable row level security;
alter table public.lotes enable row level security;
alter table public.maquinas enable row level security;
alter table public.materiais enable row level security;
alter table public.misturas enable row level security;
alter table public.motivos_devolucao enable row level security;
alter table public.operadores enable row level security;
alter table public.ordens enable row level security;
alter table public.perfis enable row level security;
alter table public.processos_abertos enable row level security;
alter table public.rotas enable row level security;
alter table public.tipos_perda enable row level security;
alter table public.transferencias enable row level security;
alter table privado.admins enable row level security;

create policy apontamentos_alterar on public.apontamentos as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy apontamentos_incluir on public.apontamentos as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text])));
create policy apontamentos_ler on public.apontamentos as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy apontamentos_remover on public.apontamentos as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy auditoria_ler on public.auditoria as permissive for select to authenticated
  using (( SELECT privado.e_admin() AS e_admin));
create policy clientes_alterar on public.clientes as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy clientes_incluir on public.clientes as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text])));
create policy clientes_ler on public.clientes as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy clientes_remover on public.clientes as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy cores_alterar on public.cores as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy cores_incluir on public.cores as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy cores_ler on public.cores as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy cores_remover on public.cores as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy crm_atividades_gerente on public.crm_atividades as permissive for all to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy crm_contatos_gerente on public.crm_contatos as permissive for all to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy crm_empresas_gerente on public.crm_empresas as permissive for all to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy crm_etapas_gerente on public.crm_etapas as permissive for all to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy crm_negocios_gerente on public.crm_negocios as permissive for all to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy devolucoes_alterar on public.devolucoes as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text])));
create policy devolucoes_incluir on public.devolucoes as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text])));
create policy devolucoes_ler on public.devolucoes as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy devolucoes_remover on public.devolucoes as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text])));
create policy envios_alterar on public.envios as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy envios_incluir on public.envios as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy envios_ler on public.envios as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy envios_remover on public.envios as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy ensaques_alterar on public.ensaques as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy ensaques_incluir on public.ensaques as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text, 'producao'::text])));
create policy ensaques_ler on public.ensaques as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy ensaques_remover on public.ensaques as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy erros_incluir on public.erros_app as permissive for insert to authenticated
  with check ((usuario = ( SELECT auth.uid() AS uid)));
create policy erros_ler on public.erros_app as permissive for select to authenticated
  using (( SELECT privado.e_admin() AS e_admin));
create policy lotes_alterar on public.lotes as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy lotes_incluir on public.lotes as permissive for insert to authenticated
  with check (((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text) OR ((( SELECT privado.meu_papel() AS meu_papel) = 'logistica'::text) AND (origem IS NULL)) OR ((( SELECT privado.meu_papel() AS meu_papel) = 'producao'::text) AND ((origem ->> 'tipo'::text) = 'separacao'::text)) OR ((( SELECT privado.meu_papel() AS meu_papel) = 'pcp'::text) AND ((origem ->> 'tipo'::text) = 'mistura'::text))));
create policy lotes_ler on public.lotes as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy lotes_remover on public.lotes as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy maquinas_alterar on public.maquinas as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy maquinas_incluir on public.maquinas as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy maquinas_ler on public.maquinas as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy maquinas_remover on public.maquinas as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy materiais_alterar on public.materiais as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy materiais_incluir on public.materiais as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy materiais_ler on public.materiais as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy materiais_remover on public.materiais as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy misturas_alterar on public.misturas as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy misturas_incluir on public.misturas as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy misturas_ler on public.misturas as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy misturas_remover on public.misturas as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy motivos_devolucao_alterar on public.motivos_devolucao as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy motivos_devolucao_incluir on public.motivos_devolucao as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy motivos_devolucao_ler on public.motivos_devolucao as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy motivos_devolucao_remover on public.motivos_devolucao as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy operadores_alterar on public.operadores as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy operadores_incluir on public.operadores as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text])));
create policy operadores_ler on public.operadores as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy operadores_remover on public.operadores as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy ordens_alterar on public.ordens as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy ordens_incluir on public.ordens as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy ordens_ler on public.ordens as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy ordens_remover on public.ordens as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy perfis_alterar on public.perfis as permissive for update to authenticated
  using (((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text) AND ((NOT privado.eh_admin(id)) OR ( SELECT privado.e_admin() AS e_admin))))
  with check (((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text) AND ((NOT privado.eh_admin(id)) OR ( SELECT privado.e_admin() AS e_admin))));
create policy perfis_ler on public.perfis as permissive for select to authenticated
  using (((id = ( SELECT auth.uid() AS uid)) OR ( SELECT privado.e_admin() AS e_admin) OR ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text) AND (NOT privado.eh_admin(id)))));
create policy perfis_remover on public.perfis as permissive for delete to authenticated
  using (((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text) AND (NOT privado.eh_admin(id))));
create policy processos_alterar on public.processos_abertos as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text])));
create policy processos_incluir on public.processos_abertos as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text])));
create policy processos_ler on public.processos_abertos as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'producao'::text])));
create policy processos_remover on public.processos_abertos as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'producao'::text, 'pcp'::text])));
create policy rotas_alterar on public.rotas as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy rotas_incluir on public.rotas as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy rotas_ler on public.rotas as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy rotas_remover on public.rotas as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy tipos_perda_alterar on public.tipos_perda as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy tipos_perda_incluir on public.tipos_perda as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));
create policy tipos_perda_ler on public.tipos_perda as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy tipos_perda_remover on public.tipos_perda as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy transferencias_alterar on public.transferencias as permissive for update to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text))
  with check ((( SELECT privado.meu_papel() AS meu_papel) = 'gerente'::text));
create policy transferencias_incluir on public.transferencias as permissive for insert to authenticated
  with check ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text, 'logistica'::text, 'producao'::text])));
create policy transferencias_ler on public.transferencias as permissive for select to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) IS NOT NULL));
create policy transferencias_remover on public.transferencias as permissive for delete to authenticated
  using ((( SELECT privado.meu_papel() AS meu_papel) = ANY (ARRAY['gerente'::text, 'pcp'::text])));

/* ---------- Gatilhos ---------- */

CREATE TRIGGER ao_criar_usuario AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION privado.novo_usuario();
CREATE TRIGGER ultimo_gerente BEFORE DELETE OR UPDATE ON public.perfis FOR EACH ROW EXECUTE FUNCTION privado.proteger_ultimo_gerente();

-- Registro de atividade em todas as tabelas do sistema.
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.apontamentos FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.cores FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.crm_atividades FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.crm_contatos FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.crm_empresas FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.crm_etapas FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.crm_negocios FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.devolucoes FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.ensaques FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.envios FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.lotes FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.maquinas FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.materiais FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.misturas FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.motivos_devolucao FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.operadores FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.ordens FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.perfis FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.processos_abertos FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.rotas FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.transferencias FOR EACH ROW EXECUTE FUNCTION privado.registrar();
CREATE TRIGGER auditar AFTER INSERT OR DELETE OR UPDATE ON public.tipos_perda FOR EACH ROW EXECUTE FUNCTION privado.registrar();

/* ---------- Permissões das tabelas ---------- */
-- Usuários logados acessam as tabelas; o que cada um pode fazer de fato é decidido pelas regras acima.
-- O banco atual também tem permissões para "anon" (visitante sem login) em cinco tabelas, herdadas do
-- padrão do Supabase. Elas não são recriadas aqui: sem login as regras de acesso já não deixam nada passar.

grant delete, insert, references, select, trigger, truncate, update on public.apontamentos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.auditoria to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.clientes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.cores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.crm_atividades to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.crm_contatos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.crm_empresas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.crm_etapas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.crm_negocios to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.devolucoes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.ensaques to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.envios to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.erros_app to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.lotes to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.maquinas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.materiais to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.misturas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.motivos_devolucao to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.operadores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.ordens to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.perfis to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.processos_abertos to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.rotas to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.transferencias to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.tipos_perda to authenticated;

/* ---------- Tempo real (atualização automática entre telas) ---------- */

alter publication supabase_realtime add table public.apontamentos;
alter publication supabase_realtime add table public.clientes;
alter publication supabase_realtime add table public.cores;
alter publication supabase_realtime add table public.crm_atividades;
alter publication supabase_realtime add table public.crm_contatos;
alter publication supabase_realtime add table public.crm_empresas;
alter publication supabase_realtime add table public.crm_etapas;
alter publication supabase_realtime add table public.crm_negocios;
alter publication supabase_realtime add table public.devolucoes;
alter publication supabase_realtime add table public.ensaques;
alter publication supabase_realtime add table public.envios;
alter publication supabase_realtime add table public.lotes;
alter publication supabase_realtime add table public.maquinas;
alter publication supabase_realtime add table public.materiais;
alter publication supabase_realtime add table public.misturas;
alter publication supabase_realtime add table public.motivos_devolucao;
alter publication supabase_realtime add table public.operadores;
alter publication supabase_realtime add table public.ordens;
alter publication supabase_realtime add table public.processos_abertos;
alter publication supabase_realtime add table public.rotas;
alter publication supabase_realtime add table public.tipos_perda;
alter publication supabase_realtime add table public.transferencias;

notify pgrst, 'reload schema';
