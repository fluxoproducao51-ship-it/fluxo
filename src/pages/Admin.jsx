import {useCallback, useEffect, useMemo, useState} from 'react';
import {useStore} from '../state/store.jsx';
import {supabase, mensagemDeErro} from '../state/banco.js';
import {divergencia, kg, pct, title, today} from '../state/data.js';
import {horasLiquidas, pausado, quebraDe} from '../state/balance.js';
import {PERFIS} from '../state/perfis.js';
import {ehMistura} from '../state/mistura.js';
import {VERSION} from '../version.js';
import {Button} from '../ui/Button.jsx';
import {Icon} from '../ui/Icon.jsx';

// The admin's own area: everything people did in the system (recorded by the database itself, so
// nothing done on a tablet escapes it), who uses it, what failed to save and what looks wrong in
// the data. Only the admin reaches this page and only the admin can read these records.

const CATEGORIAS = {
  recebimento: {rotulo: 'Recebimento', cor: '#2a78d6', icone: 'scale'},
  producao: {rotulo: 'Produção', cor: '#eb6834', icone: 'factory'},
  mistura: {rotulo: 'Mistura', cor: '#6250d6', icone: 'layers'},
  estoque: {rotulo: 'Estoque e envios', cor: '#1baf7a', icone: 'truck'},
  cadastros: {rotulo: 'Cadastros', cor: '#eda100', icone: 'bag'},
  crm: {rotulo: 'CRM', cor: '#e87ba4', icone: 'filter'},
  usuarios: {rotulo: 'Usuários', cor: '#008300', icone: 'user'}
};
const ORDEM_CAT = Object.keys(CATEGORIAS);
const ACOES = {
  INSERT: {rotulo: 'Criou', classe: 'criou', icone: 'plus'},
  UPDATE: {rotulo: 'Alterou', classe: 'alterou', icone: 'refresh'},
  DELETE: {rotulo: 'Apagou', classe: 'apagou', icone: 'trash'}
};
const PERIODOS = [
  {dias: 1, rotulo: 'Hoje'},
  {dias: 7, rotulo: '7 dias'},
  {dias: 14, rotulo: '14 dias'},
  {dias: 30, rotulo: '30 dias'}
];
const ABAS = [
  {id: 'geral', rotulo: 'Visão geral', icone: 'home'},
  {id: 'atividade', rotulo: 'Atividade', icone: 'pulse'},
  {id: 'apagados', rotulo: 'Apagados', icone: 'trash'},
  {id: 'pessoas', rotulo: 'Pessoas e acessos', icone: 'user'},
  {id: 'erros', rotulo: 'Erros', icone: 'alert'},
  {id: 'saude', rotulo: 'Saúde dos dados', icone: 'check'},
  {id: 'sistema', rotulo: 'Sistema e backup', icone: 'engrenagem'}
];
const CADASTROS = {maquinas: 'a máquina', materiais: 'o material', clientes: 'o cliente', cores: 'a cor', tipos_perda: 'o tipo de perda', motivos_devolucao: 'o motivo de devolução', operadores: 'o operador'};
const IGNORAR = new Set(['criado_em', 'criado_por', 'atualizado']);
const LIMITE = 5000;

const desdeDias = dias => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (dias - 1));
  return d.toISOString();
};
const diaLocal = iso => new Date(iso).toLocaleDateString('sv-SE');
const hora = iso => new Date(iso).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
const dataHora = iso => (iso ? `${new Date(iso).toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit'})} ${hora(iso)}` : '—');
function haQuanto(iso) {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}
function nomeDoDia(dia) {
  if (dia === today()) return 'Hoje';
  const ontem = new Date();
  ontem.setDate(ontem.getDate() - 1);
  if (dia === ontem.toLocaleDateString('sv-SE')) return 'Ontem';
  const [y, m, d] = dia.split('-');
  return new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString('pt-BR', {weekday: 'long', day: '2-digit', month: '2-digit'});
}
function aparelho(ua) {
  if (!ua) return '—';
  const so = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Outro';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [so, nav].filter(Boolean).join(' · ');
}
const iniciais = nome =>
  (nome ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0].toUpperCase())
    .join('');

function categoriaDe(r, loteDe) {
  const v = r.depois ?? r.antes ?? {};
  // A lot is born at receiving; changing it later (its route, mostly) is production planning.
  if (r.tabela === 'lotes') return v.origem?.tipo === 'mistura' ? 'mistura' : v.origem?.tipo === 'separacao' || r.acao === 'UPDATE' ? 'producao' : 'recebimento';
  if (r.tabela === 'devolucoes' || r.tabela === 'ensaques') return 'recebimento';
  if (r.tabela === 'transferencias') return 'producao';
  if (['apontamentos', 'processos_abertos', 'ordens'].includes(r.tabela)) {
    const lote = v.lote ?? v.bags?.[0]?.lote;
    return ehMistura(loteDe(lote)) ? 'mistura' : 'producao';
  }
  if (r.tabela === 'misturas') return 'mistura';
  if (r.tabela === 'envios') return 'estoque';
  if (r.tabela.startsWith('crm_')) return 'crm';
  if (r.tabela === 'perfis') return 'usuarios';
  return 'cadastros';
}

const lotesDoProcesso = v => [...new Set((v.bags ?? []).map(e => e.lote).filter(Boolean))].join(', ') || v.lote;

// One sentence a manager understands, from the raw record.
function descrever(r) {
  const a = r.antes ?? {};
  const d = r.depois ?? {};
  const v = r.depois ?? r.antes ?? {};
  const novo = r.acao === 'INSERT';
  const apagou = r.acao === 'DELETE';
  const bags = n => `${n} ${n === 1 ? 'bag' : 'bags'}`;
  switch (r.tabela) {
    case 'lotes': {
      const tipo = v.origem?.tipo === 'mistura' ? 'a mistura' : v.origem?.tipo === 'separacao' ? 'o lote filho' : 'o lote';
      if (novo) {
        const peso = (v.bags ?? []).reduce((s, x) => s + x, 0);
        if (v.origem?.tipo === 'separacao') return `Separou o lote ${v.origem.pai} e criou o lote filho ${v.lote} (${kg(peso)})`;
        if (v.origem?.tipo === 'mistura') return `Montou a mistura ${v.lote} · ${bags(v.bags?.length ?? 0)} · ${kg(peso)}`;
        return `Recebeu o lote ${v.lote} · ${title(v.cliente)} · ${bags(v.bags?.length ?? 0)} · ${kg(peso)}`;
      }
      if (apagou) return `Apagou ${tipo} ${v.lote}`;
      if (JSON.stringify(a.rota) !== JSON.stringify(d.rota)) return `Mudou a rota ${tipo.replace(/^o /, 'do ').replace(/^a /, 'da ')} ${v.lote}: ${(a.rota ?? []).map(title).join(' → ') || 'sem rota'} ⟶ ${(d.rota ?? []).map(title).join(' → ') || 'sem rota'}`;
      return `Alterou ${tipo} ${v.lote}`;
    }
    case 'apontamentos': {
      if (apagou) return `Apagou o lançamento de ${title(v.setor)} do lote ${v.lote}`;
      const sep = v.separacao?.length ? ` · separou em ${v.separacao.map(s => s.lote).join(', ')}` : '';
      const saiu = v.separacao?.length ? v.separacao.reduce((s, x) => s + (x.peso ?? 0), 0) : v.obtido ?? 0;
      return `${novo ? 'Lançou' : 'Corrigiu o lançamento de'} ${title(v.setor)} · lote ${v.lote} · ${v.bags?.length ? `${bags(v.bags.length)} · ` : ''}${kg(v.usado)} → ${kg(saiu)}${sep}`;
    }
    case 'processos_abertos': {
      const onde = `${title(v.setor)} (lote ${lotesDoProcesso(v)})`;
      if (novo) return `Iniciou ${onde} · ${v.bags?.length ? `${bags(v.bags.length)} · ` : ''}${kg(v.usado)}`;
      if (apagou) return `Encerrou o processo em ${onde}`;
      const pausaAntes = (a.pausas ?? []).some(p => !p.fim);
      const pausaDepois = (d.pausas ?? []).find(p => !p.fim);
      if (!pausaAntes && pausaDepois) return `Parou ${onde}${pausaDepois.motivo ? ` · ${title(pausaDepois.motivo)}` : ''}`;
      if (pausaAntes && !pausaDepois) return `Retomou ${onde}`;
      const na = a.bags?.length ?? 0;
      const nd = d.bags?.length ?? 0;
      if (nd > na) return `Adicionou ${bags(nd - na)} em ${onde}`;
      if (nd < na) return `Tirou ${bags(na - nd)} de ${onde} (finalizou ou retirou)`;
      return `Alterou o processo em ${onde}`;
    }
    case 'envios':
      if (apagou) return `Apagou o envio de ${kg(v.peso)} do lote ${v.lote}`;
      return `${novo ? 'Enviou' : 'Alterou o envio de'} ${kg(v.peso)} do lote ${v.lote} para ${title(v.cliente)}${v.bags?.length ? ` · ${bags(v.bags.length)}` : ''}${v.nf ? ` · NF ${v.nf}` : ''}`;
    case 'misturas':
      if (apagou) return `Apagou a mistura ${v.lote}`;
      return `${novo ? 'Registrou' : 'Alterou'} a mistura ${v.lote} · ${title(v.material)} · ${(v.itens ?? []).length} itens de ${new Set((v.itens ?? []).map(i => i.lote)).size} lotes`;
    case 'devolucoes':
      if (apagou) return `Desfez a devolução do bag ${(v.bag ?? 0) + 1} do lote ${v.lote}`;
      return `Devolveu o bag ${(v.bag ?? 0) + 1} do lote ${v.lote} ao cliente · ${kg(v.peso)}${v.motivo ? ` · ${title(v.motivo)}` : ''}`;
    case 'ensaques': {
      const pesos = v.bags ?? [];
      if (apagou) return `Desfez o ensaque da caçamba do lote ${v.lote}`;
      return `Ensacou a caçamba do lote ${v.lote}: ${kg(v.peso_original)} viraram ${pesos.length} ${pesos.length === 1 ? 'bag' : 'bags'} (${kg(pesos.reduce((s, x) => s + x, 0))})`;
    }
    case 'transferencias':
      if (apagou) return `Desfez a passagem do bag ${(v.de_bag ?? 0) + 1} do lote ${v.de_lote} para o lote ${v.para_lote}`;
      return `Passou o bag ${(v.de_bag ?? 0) + 1} do lote ${v.de_lote} (${kg(v.peso)}) para o lote ${v.para_lote}${v.processo ? ', direto para a máquina rodando' : ''}`;
    case 'ordens':
      return `${novo ? 'Criou' : apagou ? 'Apagou' : 'Alterou'} a ordem ${v.id}${v.lote ? ` do lote ${v.lote}` : ''}`;
    case 'rotas': {
      const qual = `a rota${v.tipo === 'mistura' ? ' de mistura' : ''} ${title(v.nome)}`;
      if (novo) return `Criou ${qual}: ${(v.etapas ?? []).map(title).join(' → ')}`;
      if (apagou) return `Apagou ${qual}`;
      if (a.ativo !== d.ativo) return `${d.ativo ? 'Ativou' : 'Desativou'} ${qual}`;
      return `Alterou ${qual}`;
    }
    case 'perfis':
      if (novo) return `Novo usuário: ${title(v.nome)} (${v.email})`;
      if (apagou) return `Removeu o usuário ${title(v.nome)}`;
      if (a.papel !== d.papel) return `Mudou a função de ${title(v.nome)}: ${PERFIS[a.papel]?.cargo ?? 'sem acesso'} ⟶ ${PERFIS[d.papel]?.cargo ?? 'sem acesso'}`;
      return `Alterou o usuário ${title(v.nome)}`;
    case 'crm_empresas':
      return `${novo ? 'Cadastrou' : apagou ? 'Apagou' : 'Alterou'} a empresa ${title(v.nome)}`;
    case 'crm_contatos':
      return `${novo ? 'Cadastrou' : apagou ? 'Apagou' : 'Alterou'} o contato ${title(v.nome)}`;
    case 'crm_negocios':
      if (!novo && !apagou && a.etapa_id !== d.etapa_id) return `Moveu o negócio ${v.titulo} para ${title(d.etapa_id)}`;
      if (!novo && !apagou && a.situacao !== d.situacao) return `Marcou o negócio ${v.titulo} como ${d.situacao}`;
      return `${novo ? 'Criou' : apagou ? 'Apagou' : 'Alterou'} o negócio ${v.titulo}`;
    case 'crm_atividades':
      if (!novo && !apagou && !a.concluida && d.concluida) return `Concluiu a atividade ${v.titulo}`;
      return `${novo ? 'Agendou' : apagou ? 'Apagou' : 'Alterou'} a atividade ${v.titulo}`;
    case 'crm_etapas':
      return `${novo ? 'Criou' : apagou ? 'Apagou' : 'Alterou'} a etapa ${title(v.nome)} do funil`;
    default: {
      const qual = `${CADASTROS[r.tabela] ?? r.tabela} ${title(v.nome ?? r.chave)}`;
      if (novo) return `Cadastrou ${qual}`;
      if (apagou) return `Apagou ${qual}`;
      if (a.ativo !== d.ativo) return `${d.ativo ? 'Ativou' : 'Desativou'} ${qual}`;
      return `Alterou ${qual}`;
    }
  }
}

const loteDoRegistro = r => {
  const v = r.depois ?? r.antes ?? {};
  return v.lote ?? v.para_lote ?? (typeof v.bags?.[0] === 'object' ? v.bags[0].lote : null) ?? null;
};

const mostrar = valor => {
  if (valor == null || valor === '') return '—';
  if (Array.isArray(valor)) return valor.length && typeof valor[0] !== 'object' ? valor.join(', ') : `${valor.length} itens`;
  if (typeof valor === 'object') return JSON.stringify(valor).slice(0, 140);
  if (typeof valor === 'boolean') return valor ? 'sim' : 'não';
  return String(valor).slice(0, 140);
};
const campo = k => k.replace(/_/g, ' ');

// What changed in one record: each field before and after (or the whole record when created or deleted).
function Detalhe({r}) {
  const a = r.antes ?? {};
  const d = r.depois ?? {};
  const chaves =
    r.acao === 'UPDATE'
      ? Object.keys({...a, ...d}).filter(k => !IGNORAR.has(k) && JSON.stringify(a[k]) !== JSON.stringify(d[k]))
      : Object.keys(r.acao === 'DELETE' ? a : d).filter(k => !IGNORAR.has(k) && (r.acao === 'DELETE' ? a : d)[k] != null);
  return (
    <div className="adm-detalhe">
      {chaves.length ? (
        <table>
          <tbody>
            {chaves.map(k => (
              <tr key={k}>
                <th>{campo(k)}</th>
                {r.acao === 'UPDATE' ? (
                  <>
                    <td className="antes">{mostrar(a[k])}</td>
                    <td className="seta">→</td>
                    <td className="depois">{mostrar(d[k])}</td>
                  </>
                ) : (
                  <td colSpan={3} className={r.acao === 'DELETE' ? 'antes' : 'depois'}>
                    {mostrar((r.acao === 'DELETE' ? a : d)[k])}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Sem diferença nos campos.</p>
      )}
      <small>
        Tabela {r.tabela} · registro {r.chave ?? '—'} · {dataHora(r.quando)}
      </small>
    </div>
  );
}

function Linha({r, aberta, onAbrir, onPessoa}) {
  const {abrirLote, loteDe} = useStore();
  const cat = CATEGORIAS[r.categoria];
  const acao = ACOES[r.acao];
  const lote = loteDoRegistro(r);
  return (
    <li className={`adm-linha ${acao.classe} ${aberta ? 'aberta' : ''}`}>
      <button type="button" className="adm-linha-corpo" onClick={onAbrir} aria-expanded={aberta}>
        <span className="adm-hora">{hora(r.quando)}</span>
        <span className="adm-avatar" title={r.nome ?? 'Sistema'}>
          {r.nome ? iniciais(r.nome) : <Icon name="engrenagem" size={12} />}
        </span>
        <span className="adm-texto">
          <span className="adm-frase">
            <span className={`adm-acao ${acao.classe}`}>
              <Icon name={acao.icone} size={11} stroke={2.4} />
              {acao.rotulo}
            </span>
            {r.texto}
          </span>
          <small>
            <span className="adm-quem" role="link" tabIndex={0} onClick={e => (e.stopPropagation(), onPessoa?.(r.usuario))} onKeyDown={e => e.key === 'Enter' && (e.stopPropagation(), onPessoa?.(r.usuario))}>
              {title(r.nome) || 'Sistema'}
            </span>
            {r.papel ? ` · ${PERFIS[r.papel]?.cargo ?? r.papel}` : ''}
          </small>
        </span>
        <span className="adm-cat" style={{'--c': cat.cor}}>
          <i />
          {cat.rotulo}
        </span>
        <Icon name={aberta ? 'chevronUp' : 'chevronDown'} size={14} />
      </button>
      {aberta && (
        <>
          <Detalhe r={r} />
          {lote && loteDe(lote) && (
            <div className="adm-linha-acoes">
              <Button size="sm" icon="flow" label={`Abrir o lote ${lote}`} onClick={() => abrirLote(lote)} />
            </div>
          )}
        </>
      )}
    </li>
  );
}

// The day-by-day list, with "show more" instead of thousands of rows at once.
function ListaPorDia({itens, vazio, onPessoa}) {
  const [abertas, setAbertas] = useState(() => new Set());
  const [quantos, setQuantos] = useState(80);
  const visiveis = itens.slice(0, quantos);
  const dias = [];
  for (const r of visiveis) {
    const dia = diaLocal(r.quando);
    if (dias[dias.length - 1]?.dia !== dia) dias.push({dia, itens: []});
    dias[dias.length - 1].itens.push(r);
  }
  const alternar = id =>
    setAbertas(s => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  if (!itens.length) return <p className="adm-vazio">{vazio}</p>;
  return (
    <div className="adm-dias">
      {dias.map(g => (
        <section key={g.dia}>
          <h4 className="adm-dia">
            {nomeDoDia(g.dia)} <span>{itens.filter(r => diaLocal(r.quando) === g.dia).length}</span>
          </h4>
          <ul className="adm-lista">
            {g.itens.map(r => (
              <Linha key={r.id} r={r} aberta={abertas.has(r.id)} onAbrir={() => alternar(r.id)} onPessoa={onPessoa} />
            ))}
          </ul>
        </section>
      ))}
      {itens.length > quantos && (
        <div style={{textAlign: 'center'}}>
          <Button label={`Mostrar mais (${itens.length - quantos} restantes)`} onClick={() => setQuantos(q => q + 150)} />
        </div>
      )}
    </div>
  );
}

// Horizontal bars: one per item, clickable.
function Barras({titulo, itens, onEscolher, vazio = 'Nada no período.'}) {
  const max = Math.max(1, ...itens.map(i => i.valor));
  return (
    <section className="eg-card">
      <div className="eg-card-topo">
        <h3>{titulo}</h3>
      </div>
      {itens.length ? (
        <div className="eg-barras">
          {itens.map(i => (
            <button key={i.chave} type="button" className="eg-barra" onClick={() => onEscolher?.(i.chave)} title={`${i.rotulo}: ${i.valor}`}>
              <span className="eg-barra-nome">{i.rotulo}</span>
              <span className="eg-barra-trilho">
                <span className="eg-seg" style={{width: `${(i.valor / max) * 100}%`, background: i.cor ?? '#2a78d6'}} />
              </span>
              <span className="eg-barra-valor">{i.valor}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="eg-vazio">{vazio}</p>
      )}
    </section>
  );
}

// Actions per day, newest on the right; deletions drawn apart so they stand out.
function PorDia({logs, dias}) {
  const lista = [];
  for (let i = dias - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dia = d.toLocaleDateString('sv-SE');
    const doDia = logs.filter(r => diaLocal(r.quando) === dia);
    lista.push({dia, total: doDia.length, apagou: doDia.filter(r => r.acao === 'DELETE').length});
  }
  const max = Math.max(1, ...lista.map(x => x.total));
  return (
    <section className="eg-card adm-pordia">
      <div className="eg-card-topo">
        <h3>Ações por dia</h3>
        <small className="adm-legenda">
          <i style={{background: '#2a78d6'}} /> Criou ou alterou <i style={{background: '#c81e1e'}} /> Apagou
        </small>
      </div>
      <div className="adm-colunas" style={{gridTemplateColumns: `repeat(${lista.length}, minmax(0, 1fr))`}}>
        {lista.map(x => (
          <div key={x.dia} className="adm-coluna" title={`${nomeDoDia(x.dia)}: ${x.total} ações${x.apagou ? `, ${x.apagou} exclusões` : ''}`}>
            <span className="adm-coluna-valor">{x.total || ''}</span>
            <span className="adm-coluna-area">
              {x.total > 0 && (
                <span className="adm-coluna-pilha" style={{height: `${(x.total / max) * 100}%`}}>
                  <span style={{flexGrow: x.total - x.apagou, background: '#2a78d6'}} />
                  {x.apagou > 0 && <span style={{flexGrow: x.apagou, background: '#c81e1e'}} />}
                </span>
              )}
            </span>
            <span className="adm-coluna-nome">{x.dia.slice(8, 10)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------- Data health: what a manager would want to fix ---------- */

function useSaude() {
  const {lotes, balances, abertos, apontamentos} = useStore();
  return useMemo(() => {
    const agora = Date.now();
    const lista = [];
    for (const p of abertos) {
      const h = horasLiquidas(p, agora);
      if (h > 12) lista.push({tipo: 'Processo aberto há mais de 12 h', grau: 'serio', texto: `${title(p.setor)} · lote ${lotesDoProcesso(p)} · ${Math.round(h)} h rodando · ${title(p.operador)}`, lote: p.lote});
      const pausa = p.pausas.find(x => !x.fim);
      if (pausado(p) && agora - Date.parse(pausa.inicio) > 2 * 3600000)
        lista.push({tipo: 'Máquina parada há mais de 2 h', grau: 'serio', texto: `${title(p.setor)} · ${title(pausa.motivo)} · desde ${dataHora(pausa.inicio)}`, lote: p.lote});
    }
    for (const l of lotes) {
      const b = balances.get(l.lote);
      if (!b) continue;
      if (b.porBag && b.steps.some(s => !s.setor && s.bags.length)) lista.push({tipo: 'Lote sem rota', grau: 'atencao', texto: `Lote ${l.lote} · ${title(l.cliente)} · recebido em ${l.data.split('-').reverse().join('/')}`, lote: l.lote});
      const div = divergencia(l);
      if (div && Math.abs(div.pct) > 0.05) lista.push({tipo: 'Balança × nota fiscal acima de 5%', grau: 'atencao', texto: `Lote ${l.lote} · ${div.kg > 0 ? '+' : ''}${kg(div.kg)} (${pct(div.pct)})`, lote: l.lote});
      const ultima = [l.data, ...b.apontamentos.map(a => a.data)].sort().pop();
      const parado = Math.round((Date.parse(today()) - Date.parse(ultima)) / 86400000);
      if (b.pend > 0 && !b.maquina && parado > 15) lista.push({tipo: 'Material parado há mais de 15 dias', grau: 'atencao', texto: `Lote ${l.lote} · ${kg(b.pend)} aguardando · ${parado} dias sem movimento`, lote: l.lote});
    }
    const limite = new Date(agora - 30 * 86400000).toLocaleDateString('sv-SE');
    for (const a of apontamentos) {
      if (a.data < limite || !a.usado || a.separacao?.length) continue;
      const q = quebraDe(a) / a.usado;
      if (q > 0.3) lista.push({tipo: 'Quebra acima de 30% num lançamento', grau: 'atencao', texto: `${title(a.setor)} · lote ${a.lote} · ${a.data.split('-').reverse().join('/')} · ${pct(q)} · ${title(a.operador)}`, lote: a.lote});
    }
    return lista;
  }, [lotes, balances, abertos, apontamentos]);
}

function Saude({onLote}) {
  const lista = useSaude();
  const grupos = [...new Set(lista.map(x => x.tipo))].map(tipo => ({tipo, itens: lista.filter(x => x.tipo === tipo)}));
  if (!lista.length)
    return (
      <div className="adm-ok">
        <Icon name="check" size={18} /> Nada fora do normal nos dados agora.
      </div>
    );
  return (
    <div className="adm-saude">
      {grupos.map(g => (
        <section key={g.tipo} className={`eg-card adm-alerta ${g.itens[0].grau}`}>
          <div className="eg-card-topo">
            <h3>
              <Icon name="alert" size={14} /> {g.tipo}
            </h3>
            <small>{g.itens.length}</small>
          </div>
          <ul>
            {g.itens.slice(0, 20).map((x, i) => (
              <li key={i}>
                <button type="button" className="trail-link" onClick={() => onLote(x.lote)}>
                  {x.texto}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------- Loading ---------- */

function useDadosAdmin(dias) {
  const [dados, setDados] = useState({carregando: true, logs: [], erros: [], acessos: [], falha: null, quando: null});
  const carregar = useCallback(async () => {
    setDados(d => ({...d, carregando: true}));
    const [logs, erros, acessos] = await Promise.all([
      supabase.from('auditoria').select('*').gte('quando', desdeDias(dias)).order('quando', {ascending: false}).limit(LIMITE),
      supabase.from('erros_app').select('*').gte('quando', desdeDias(30)).order('quando', {ascending: false}).limit(500),
      supabase.rpc('admin_acessos')
    ]);
    const falha = logs.error ?? erros.error ?? acessos.error;
    setDados({
      carregando: false,
      falha: falha ? mensagemDeErro(falha) : null,
      logs: (logs.data ?? []).sort((a, b) => b.quando.localeCompare(a.quando)),
      erros: (erros.data ?? []).sort((a, b) => b.quando.localeCompare(a.quando)),
      acessos: acessos.data ?? [],
      quando: new Date().toISOString()
    });
  }, [dias]);
  useEffect(() => {
    carregar();
    const id = setInterval(carregar, 60000);
    return () => clearInterval(id);
  }, [carregar]);
  return [dados, carregar];
}

/* ---------- People and access ---------- */

const situacaoDe = u => {
  if (u.bloqueado_ate && Date.parse(u.bloqueado_ate) > Date.now()) return {rotulo: 'Bloqueado', classe: 'vermelho'};
  if (!u.papel) return {rotulo: 'Sem acesso', classe: 'cinza'};
  return {rotulo: 'Ativo', classe: 'verde'};
};

function DetalhePessoa({u, resumo, ultimas, onPessoa, onMudou}) {
  const {notify} = useStore();
  const [confirmando, setConfirmando] = useState(null);
  const [fazendo, setFazendo] = useState(false);
  const situacao = situacaoDe(u);
  const executar = async (funcao, ok) => {
    setFazendo(true);
    const {data, error} = await supabase.rpc(funcao, {alvo: u.id});
    setFazendo(false);
    setConfirmando(null);
    if (error) return notify({status: 'Não foi possível', title: title(u.nome) || u.email, detail: error.message, icon: 'alert'});
    notify({...ok(data), icon: funcao === 'admin_apagar_usuario' ? 'trash' : 'lock'});
    onMudou();
  };
  const fatos = [
    ['E-mail', u.email],
    ['Função', u.papel ? PERFIS[u.papel]?.cargo ?? u.papel : 'Sem acesso'],
    ['Situação', situacao.rotulo + (situacao.rotulo === 'Bloqueado' ? ` até ${dataHora(u.bloqueado_ate)}` : '')],
    ['Conta criada', dataHora(u.criado_em)],
    ['E-mail confirmado', u.email_confirmado ? 'Sim' : 'Não'],
    ['Último login', dataHora(u.ultimo_login)],
    ['Usou por último', `${haQuanto(u.ultimo_uso)}${u.ultimo_uso ? ` · ${dataHora(u.ultimo_uso)}` : ''}`],
    ['Sessões abertas', u.sessoes ?? '—'],
    ['Aparelho', aparelho(u.aparelho)],
    ['IP do último acesso', u.ip ?? '—'],
    ['Ações no período', resumo?.total ?? 0],
    ['Exclusões no período', resumo?.apagou ?? 0]
  ];
  return (
    <div className="adm-pessoa-detalhe">
      <div className="adm-fatos">
        {fatos.map(([r, v]) => (
          <div key={r}>
            <span>{r}</span>
            <b className={r === 'Exclusões no período' && v ? 'vermelho' : ''}>{v}</b>
          </div>
        ))}
      </div>
      <div className="adm-pessoa-ultimas">
        <h4>Últimas ações</h4>
        {ultimas.length ? (
          <ul className="adm-mini">
            {ultimas.map(r => (
              <li key={r.id}>
                <span className="adm-hora">{dataHora(r.quando)}</span>
                <span>
                  <span className={`adm-acao ${ACOES[r.acao].classe}`}>{ACOES[r.acao].rotulo}</span>
                  {r.texto}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="eg-vazio">Nenhuma ação no período.</p>
        )}
        {ultimas.length > 0 && (
          <button type="button" className="trail-link" onClick={() => onPessoa(u.id)}>
            Ver toda a atividade
          </button>
        )}
      </div>
      <div className="adm-pessoa-acoes">
        {confirmando === 'sessoes' ? (
          <div className="adm-confirma">
            <p>
              Derrubar <b>{title(u.nome) || u.email}</b> de todos os aparelhos? A pessoa vai precisar entrar de novo (o acesso atual vale por até 1 hora).
            </p>
            <Button variant="primary" size="sm" label={fazendo ? 'Encerrando…' : 'Sim, encerrar'} disabled={fazendo} onClick={() => executar('admin_encerrar_sessoes', n => ({status: 'Sessões encerradas', title: title(u.nome) || u.email, detail: `${n ?? 0} ${n === 1 ? 'sessão encerrada' : 'sessões encerradas'}`}))} />
            <Button size="sm" label="Não" onClick={() => setConfirmando(null)} />
          </div>
        ) : confirmando === 'apagar' ? (
          <div className="adm-confirma perigo">
            <p>
              Apagar <b>{title(u.nome) || u.email}</b> de vez? O login deixa de existir e não dá para desfazer. O que essa pessoa lançou continua no sistema com o nome dela.
            </p>
            <Button variant="danger-solido" size="sm" icon="trash" label={fazendo ? 'Apagando…' : 'Sim, apagar usuário'} disabled={fazendo} onClick={() => executar('admin_apagar_usuario', () => ({status: 'Usuário apagado', title: title(u.nome) || u.email}))} />
            <Button size="sm" label="Não" onClick={() => setConfirmando(null)} />
          </div>
        ) : (
          <>
            <Button size="sm" icon="lock" label="Encerrar sessões" disabled={!u.sessoes} onClick={() => setConfirmando('sessoes')} />
            <Button variant="danger" size="sm" icon="trash" label="Apagar usuário" onClick={() => setConfirmando('apagar')} />
          </>
        )}
      </div>
    </div>
  );
}

function Pessoas({acessos, pessoas, logs, carregando, onPessoa, onMudou}) {
  const [aberta, setAberta] = useState(null);
  const [busca, setBusca] = useState('');
  const q = busca.trim().toLowerCase();
  const lista = acessos.filter(u => !q || (u.nome ?? '').toLowerCase().includes(q) || (u.email ?? '').toLowerCase().includes(q));
  const agora = acessos.filter(u => u.ultimo_uso && Date.now() - Date.parse(u.ultimo_uso) < 15 * 60000).length;
  const semEntrar = acessos.filter(u => !u.ultimo_uso || Date.now() - Date.parse(u.ultimo_uso) > 30 * 86400000).length;
  const semAcesso = acessos.filter(u => !u.papel).length;
  return (
    <>
      <section className="adm-kpis adm-kpis-4">
        {[
          ['Pessoas com login', acessos.length],
          ['Usando agora', agora],
          ['Sem entrar há 30 dias', semEntrar],
          ['Sem função (sem acesso)', semAcesso]
        ].map(([r, v]) => (
          <div key={r} className="adm-kpi">
            <span>{r}</span>
            <b>{v}</b>
          </div>
        ))}
      </section>
      <section className="eg-card">
        <div className="eg-card-topo">
          <h3>Pessoas ({lista.length})</h3>
          <label className="search" style={{maxWidth: 280}}>
            <Icon name="search" size={16} />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar pessoa" aria-label="Procurar pessoa" />
          </label>
        </div>
        <div className="dtable-wrap">
          <table className="dtable adm-pessoas">
            <thead>
              <tr>
                <th>Pessoa</th>
                <th>Função</th>
                <th>Situação</th>
                <th>Usou por último</th>
                <th>Aparelho</th>
                <th className="n">Ações</th>
                <th className="n">Apagou</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lista.map(u => {
                const p = pessoas.find(x => x.usuario === u.id);
                const recente = u.ultimo_uso && Date.now() - Date.parse(u.ultimo_uso) < 15 * 60000;
                const situacao = situacaoDe(u);
                const on = aberta === u.id;
                return [
                  <tr key={u.id} className={on ? 'on' : ''} onClick={() => setAberta(on ? null : u.id)} style={{cursor: 'pointer'}}>
                    <td>
                      <span className="adm-pessoa">
                        <span className={`adm-online ${recente ? 'on' : ''}`} title={recente ? 'Usando agora' : ''} />
                        <span>
                          <b>{title(u.nome) || '—'}</b>
                          <small>{u.email}</small>
                        </span>
                      </span>
                    </td>
                    <td>{u.papel ? PERFIS[u.papel]?.cargo ?? u.papel : <span className="adm-sem">—</span>}</td>
                    <td>
                      <span className={`adm-situacao ${situacao.classe}`}>{situacao.rotulo}</span>
                    </td>
                    <td>{haQuanto(u.ultimo_uso)}</td>
                    <td>{aparelho(u.aparelho)}</td>
                    <td className="n">{p?.total ?? '—'}</td>
                    <td className="n">{p?.apagou ? <b style={{color: '#c81e1e'}}>{p.apagou}</b> : '—'}</td>
                    <td className="n">
                      <Icon name={on ? 'chevronUp' : 'chevronDown'} size={14} />
                    </td>
                  </tr>,
                  on && (
                    <tr key={`${u.id}-d`} className="adm-pessoa-linha">
                      <td colSpan={8}>
                        <DetalhePessoa u={u} resumo={p} ultimas={logs.filter(r => r.usuario === u.id).slice(0, 6)} onPessoa={onPessoa} onMudou={onMudou} />
                      </td>
                    </tr>
                  )
                ];
              })}
            </tbody>
          </table>
        </div>
        {!acessos.length && !carregando && <p className="eg-vazio">Lista de acessos indisponível.</p>}
      </section>
    </>
  );
}

/* ---------- System: connection and backup ---------- */

const TABELAS_BACKUP = [
  'materiais', 'clientes', 'cores', 'tipos_perda', 'motivos_devolucao', 'operadores', 'maquinas', 'rotas',
  'lotes', 'ordens', 'misturas', 'apontamentos', 'processos_abertos', 'envios', 'devolucoes', 'ensaques', 'transferencias', 'perfis',
  'crm_etapas', 'crm_empresas', 'crm_contatos', 'crm_negocios', 'crm_atividades', 'erros_app'
];
const CHAVE_BACKUP = 'fluxo-ultimo-backup';

async function lerTudo(tabela) {
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    const {data, error} = await supabase.from(tabela).select('*').range(de, de + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    linhas.push(...data);
    if (data.length < 1000) return linhas;
  }
}

const medir = async fn => {
  const t0 = performance.now();
  try {
    const detalhe = await fn();
    return {ok: true, ms: Math.round(performance.now() - t0), detalhe};
  } catch (erro) {
    return {ok: false, ms: Math.round(performance.now() - t0), detalhe: erro?.message ?? String(erro)};
  }
};

// Each piece of Supabase the system depends on, tested for real, with how long it took.
async function testarConexao() {
  const banco = await medir(async () => {
    const {count, error} = await supabase.from('lotes').select('lote', {count: 'exact', head: true});
    if (error) throw error;
    return `${count ?? 0} lotes lidos`;
  });
  const login = await medir(async () => {
    const {data, error} = await supabase.auth.getUser();
    if (error) throw error;
    const {data: s} = await supabase.auth.getSession();
    const expira = s.session?.expires_at ? new Date(s.session.expires_at * 1000) : null;
    return `${data.user?.email ?? 'sessão válida'}${expira ? ` · acesso renova às ${expira.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'})}` : ''}`;
  });
  const tempoReal = await medir(
    () =>
      new Promise((ok, falha) => {
        const canal = supabase.channel(`teste-admin-${Date.now()}`);
        const fim = setTimeout(() => {
          supabase.removeChannel(canal);
          falha(new Error('Sem resposta em 8 segundos'));
        }, 8000);
        canal.subscribe(status => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(fim);
            supabase.removeChannel(canal);
            ok('Atualização automática entre telas funcionando');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(fim);
            supabase.removeChannel(canal);
            falha(new Error(status === 'TIMED_OUT' ? 'Tempo esgotado' : 'Erro no canal'));
          }
        });
      })
  );
  let status = null;
  const funcoes = await medir(async () => {
    const {data, error} = await supabase.rpc('admin_status');
    if (error) throw error;
    status = data;
    return `Banco ${data?.versao ?? ''}`.trim();
  });
  return {quando: new Date().toISOString(), itens: [['Banco de dados', banco], ['Login', login], ['Tempo real', tempoReal], ['Funções do admin', funcoes]], status};
}

function Sistema() {
  const {notify} = useStore();
  const [teste, setTeste] = useState(null);
  const [testando, setTestando] = useState(false);
  const [comAtividade, setComAtividade] = useState(false);
  const [backup, setBackup] = useState({fazendo: false, etapa: null});
  const [ultimo, setUltimo] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_BACKUP);
    } catch {
      return null;
    }
  });
  const testar = useCallback(async () => {
    setTestando(true);
    setTeste(await testarConexao());
    setTestando(false);
  }, []);
  useEffect(() => {
    testar();
  }, [testar]);

  const baixar = async () => {
    setBackup({fazendo: true, etapa: 'Começando…'});
    try {
      const tabelas = {};
      const lista = comAtividade ? [...TABELAS_BACKUP, 'auditoria'] : TABELAS_BACKUP;
      for (const [i, t] of lista.entries()) {
        setBackup({fazendo: true, etapa: `Lendo ${t} (${i + 1} de ${lista.length})`});
        tabelas[t] = await lerTudo(t);
      }
      const agora = new Date();
      const arquivo = {sistema: 'Fluxo', versao: VERSION, gerado_em: agora.toISOString(), tabelas};
      const blob = new Blob([JSON.stringify(arquivo)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const carimbo = agora.toLocaleString('sv-SE').replace(/[: ]/g, '-').slice(0, 16);
      a.href = url;
      a.download = `fluxo-backup-${carimbo}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      const total = Object.values(tabelas).reduce((s, l) => s + l.length, 0);
      try {
        localStorage.setItem(CHAVE_BACKUP, agora.toISOString());
      } catch {
        // Only the "last backup" note is lost.
      }
      setUltimo(agora.toISOString());
      notify({status: 'Backup baixado', title: a.download, detail: `${total.toLocaleString('pt-BR')} registros de ${lista.length} tabelas · ${(blob.size / 1048576).toFixed(1)} MB`, icon: 'check'});
    } catch (erro) {
      notify({status: 'Backup não concluído', title: 'Não foi possível ler tudo', detail: erro.message, icon: 'alert'});
    }
    setBackup({fazendo: false, etapa: null});
  };

  const tudoOk = teste?.itens.every(([, r]) => r.ok);
  return (
    <>
      <section className="eg-card">
        <div className="eg-card-topo">
          <h3>Conexão com o Supabase</h3>
          <Button size="sm" icon="refresh" label={testando ? 'Testando…' : 'Testar de novo'} disabled={testando} onClick={testar} />
        </div>
        {teste && (
          <div className={`adm-conexao-resumo ${tudoOk ? 'ok' : 'falha'}`}>
            <Icon name={tudoOk ? 'check' : 'alert'} size={16} />
            {tudoOk ? 'Tudo funcionando' : 'Algo não respondeu: veja abaixo'} · testado {haQuanto(teste.quando)}
          </div>
        )}
        <div className="adm-conexao">
          {(teste?.itens ?? [['Banco de dados'], ['Login'], ['Tempo real'], ['Funções do admin']]).map(([nome, r]) => (
            <div key={nome} className={`adm-conexao-item ${r ? (r.ok ? 'ok' : 'falha') : ''}`}>
              <span className="adm-conexao-luz" />
              <div>
                <b>{nome}</b>
                <small>{r ? r.detalhe : 'Testando…'}</small>
              </div>
              {r && <span className={`adm-ms ${r.ms > 1500 ? 'lento' : ''}`}>{r.ms} ms</span>}
            </div>
          ))}
        </div>
      </section>

      {teste?.status && (
        <section className="eg-card">
          <div className="eg-card-topo">
            <h3>Banco de dados</h3>
            <small>
              {teste.status.versao} · tamanho {teste.status.tamanho}
            </small>
          </div>
          <div className="adm-sistema-numeros">
            {Object.entries(teste.status.tabelas ?? {}).map(([t, n]) => (
              <div key={t}>
                <span>{campo(t)}</span>
                <b>{Number(n).toLocaleString('pt-BR')}</b>
              </div>
            ))}
          </div>
          {teste.status.tamanho_bytes > 400 * 1048576 && <p className="adm-aviso">O banco passou de 400 MB. No plano gratuito do Supabase o limite é 500 MB.</p>}
        </section>
      )}

      <section className="eg-card adm-backup">
        <div className="eg-card-topo">
          <h3>Backup</h3>
          <small>{ultimo ? `Último backup baixado neste computador ${haQuanto(ultimo)} (${dataHora(ultimo)})` : 'Nenhum backup baixado neste computador ainda'}</small>
        </div>
        <p>
          Baixa um arquivo com todos os dados do sistema: lotes, lançamentos, envios, misturas, cadastros, usuários e CRM. Guarde num lugar seguro (Google Drive, e-mail, pen drive). Se algo for apagado ou der
          errado, os dados estão nesse arquivo.
        </p>
        <label className="check">
          <input type="checkbox" checked={comAtividade} onChange={e => setComAtividade(e.target.checked)} />
          Incluir o registro de atividade (deixa o arquivo maior)
        </label>
        <div className="adm-backup-acoes">
          <Button variant="primary" icon="check" label={backup.fazendo ? 'Gerando…' : 'Baixar backup agora'} disabled={backup.fazendo} onClick={baixar} />
          {backup.etapa && <span className="adm-hora">{backup.etapa}</span>}
        </div>
        <p className="adm-nota">
          Os backups automáticos do próprio Supabase dependem do plano contratado: no plano gratuito não há backup para baixar pelo painel; nos planos pagos ficam em Database › Backups. Este botão funciona em qualquer
          plano. A senha dos usuários não vai no arquivo.
        </p>
      </section>
    </>
  );
}

/* ---------- Page ---------- */

export function Admin() {
  const {loteDe, abrirLote, lotes, apontamentos, envios, misturas, abertos} = useStore();
  const [aba, setAba] = useState('geral');
  const [dias, setDias] = useState(7);
  const [dados, recarregar] = useDadosAdmin(dias);
  const [filtro, setFiltro] = useState({categoria: null, acao: '', usuario: '', busca: ''});
  const saude = useSaude();

  const logs = useMemo(() => dados.logs.map(r => ({...r, categoria: categoriaDe(r, loteDe), texto: descrever(r)})), [dados.logs, loteDe]);
  const hoje = logs.filter(r => diaLocal(r.quando) === today());
  const apagados = logs.filter(r => r.acao === 'DELETE');
  const pessoas = useMemo(() => {
    const mapa = new Map();
    for (const r of logs) {
      if (!r.usuario) continue;
      const p = mapa.get(r.usuario) ?? {usuario: r.usuario, nome: r.nome, total: 0, apagou: 0};
      p.total += 1;
      if (r.acao === 'DELETE') p.apagou += 1;
      mapa.set(r.usuario, p);
    }
    return [...mapa.values()].sort((a, b) => b.total - a.total);
  }, [logs]);

  const termo = filtro.busca.trim().toLowerCase();
  const filtrados = logs.filter(
    r =>
      (!filtro.categoria || r.categoria === filtro.categoria) &&
      (!filtro.acao || r.acao === filtro.acao) &&
      (!filtro.usuario || r.usuario === filtro.usuario) &&
      (!termo || r.texto.toLowerCase().includes(termo) || (r.nome ?? '').toLowerCase().includes(termo) || (r.chave ?? '').toLowerCase().includes(termo))
  );
  const verPessoa = usuario => {
    if (!usuario) return;
    setFiltro(f => ({...f, usuario, categoria: null, acao: '', busca: ''}));
    setAba('atividade');
  };
  const verCategoria = categoria => {
    setFiltro(f => ({...f, categoria, usuario: '', acao: '', busca: ''}));
    setAba('atividade');
  };
  const ativosHoje = new Set(hoje.map(r => r.usuario).filter(Boolean)).size;
  const errosSemana = dados.erros.filter(e => Date.now() - Date.parse(e.quando) < 7 * 86400000).length;
  const naoAdmin = dados.acessos.filter(u => !u.admin);

  return (
    <main className="page adm">
      <div className="adm-topo">
        <div>
          <h1 className="page-title">
            <Icon name="lock" size={20} /> Admin
          </h1>
          <p className="page-sub">Tudo o que acontece no sistema, quem usa e o que precisa de atenção. Só você vê esta área.</p>
        </div>
        <div className="adm-topo-acoes">
          <div className="seg" role="radiogroup" aria-label="Período">
            {PERIODOS.map(p => (
              <button key={p.dias} type="button" role="radio" aria-checked={dias === p.dias} className={`seg-btn ${dias === p.dias ? 'on' : ''}`} onClick={() => setDias(p.dias)}>
                {p.rotulo}
              </button>
            ))}
          </div>
          <Button icon="refresh" label={dados.carregando ? 'Atualizando…' : 'Atualizar'} onClick={recarregar} disabled={dados.carregando} />
        </div>
      </div>

      {dados.falha && (
        <div className="adm-falha">
          <Icon name="alert" size={16} /> Não foi possível ler os registros: {dados.falha}
        </div>
      )}
      {logs.length >= LIMITE && <div className="adm-falha leve">Mostrando as {LIMITE} ações mais recentes do período. Escolha um período menor para ver tudo.</div>}

      <nav className="adm-abas" role="tablist">
        {ABAS.map(a => (
          <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} className={`adm-aba ${aba === a.id ? 'on' : ''}`} onClick={() => setAba(a.id)}>
            <Icon name={a.icone} size={15} />
            {a.rotulo}
            {a.id === 'apagados' && apagados.length > 0 && <span className="adm-n vermelho">{apagados.length}</span>}
            {a.id === 'erros' && errosSemana > 0 && <span className="adm-n vermelho">{errosSemana}</span>}
            {a.id === 'saude' && saude.length > 0 && <span className="adm-n">{saude.length}</span>}
          </button>
        ))}
      </nav>

      {aba === 'geral' && (
        <>
          <section className="adm-kpis">
            {[
              ['Ações hoje', hoje.length, null, () => setAba('atividade')],
              ['Lançamentos de produção hoje', hoje.filter(r => r.tabela === 'apontamentos' && r.acao === 'INSERT').length, null, () => verCategoria('producao')],
              ['Exclusões hoje', hoje.filter(r => r.acao === 'DELETE').length, 'vermelho', () => setAba('apagados')],
              ['Pessoas ativas hoje', ativosHoje, null, () => setAba('pessoas')],
              ['Erros de gravação (7 dias)', errosSemana, errosSemana ? 'vermelho' : null, () => setAba('erros')],
              ['Alertas nos dados', saude.length, saude.length ? 'amarelo' : null, () => setAba('saude')]
            ].map(([rotulo, valor, tom, ir]) => (
              <button key={rotulo} type="button" className={`adm-kpi ${tom && valor ? tom : ''}`} onClick={ir}>
                <span>{rotulo}</span>
                <b>{valor}</b>
              </button>
            ))}
          </section>
          <div className="eg-grade">
            <PorDia logs={logs} dias={Math.max(dias, 7)} />
            <Barras
              titulo="Por categoria"
              itens={ORDEM_CAT.map(c => ({chave: c, rotulo: CATEGORIAS[c].rotulo, cor: CATEGORIAS[c].cor, valor: logs.filter(r => r.categoria === c).length})).filter(x => x.valor)}
              onEscolher={verCategoria}
            />
            <Barras titulo="Quem mais lançou" itens={pessoas.slice(0, 8).map(p => ({chave: p.usuario, rotulo: title(p.nome) || '—', valor: p.total}))} onEscolher={verPessoa} />
            <section className="eg-card">
              <div className="eg-card-topo">
                <h3>Últimas exclusões</h3>
                {apagados.length > 0 && (
                  <button type="button" className="trail-link" onClick={() => setAba('apagados')}>
                    Ver todas
                  </button>
                )}
              </div>
              {apagados.length ? (
                <ul className="adm-mini">
                  {apagados.slice(0, 6).map(r => (
                    <li key={r.id}>
                      <span className="adm-hora">{dataHora(r.quando)}</span>
                      <span>
                        <b>{title(r.nome) || 'Sistema'}</b> {r.texto.charAt(0).toLowerCase() + r.texto.slice(1)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="eg-vazio">Nada apagado no período.</p>
              )}
            </section>
          </div>
          <section className="eg-card adm-sistema">
            <div className="eg-card-topo">
              <h3>Sistema</h3>
              <small>
                Versão {VERSION} · atualizado {dados.quando ? haQuanto(dados.quando) : '—'} ·{' '}
                <button type="button" className="trail-link" onClick={() => setAba('sistema')}>
                  Conexão e backup
                </button>
              </small>
            </div>
            <div className="adm-sistema-numeros">
              {[
                ['Lotes', lotes.length],
                ['Lançamentos', apontamentos.length],
                ['Processos abertos', abertos.length],
                ['Envios', envios.length],
                ['Misturas', misturas.length],
                ['Usuários', naoAdmin.length]
              ].map(([r, v]) => (
                <div key={r}>
                  <span>{r}</span>
                  <b>{v}</b>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {aba === 'atividade' && (
        <>
          <div className="adm-filtros">
            <div className="adm-cats">
              <button type="button" className={`adm-chip ${!filtro.categoria ? 'on' : ''}`} onClick={() => setFiltro(f => ({...f, categoria: null}))}>
                Tudo <span>{logs.length}</span>
              </button>
              {ORDEM_CAT.map(c => {
                const n = logs.filter(r => r.categoria === c).length;
                if (!n) return null;
                return (
                  <button key={c} type="button" className={`adm-chip ${filtro.categoria === c ? 'on' : ''}`} style={{'--c': CATEGORIAS[c].cor}} onClick={() => setFiltro(f => ({...f, categoria: f.categoria === c ? null : c}))}>
                    <i />
                    {CATEGORIAS[c].rotulo} <span>{n}</span>
                  </button>
                );
              })}
            </div>
            <div className="adm-filtros-linha">
              <select className="input" value={filtro.acao} onChange={e => setFiltro(f => ({...f, acao: e.target.value}))} aria-label="Ação">
                <option value="">Todas as ações</option>
                <option value="INSERT">Criou</option>
                <option value="UPDATE">Alterou</option>
                <option value="DELETE">Apagou</option>
              </select>
              <select className="input" value={filtro.usuario} onChange={e => setFiltro(f => ({...f, usuario: e.target.value}))} aria-label="Pessoa">
                <option value="">Todas as pessoas</option>
                {pessoas.map(p => (
                  <option key={p.usuario} value={p.usuario}>
                    {title(p.nome) || '—'} ({p.total})
                  </option>
                ))}
              </select>
              <label className="search" style={{flex: 1, maxWidth: 'none'}}>
                <Icon name="search" size={16} />
                <input value={filtro.busca} onChange={e => setFiltro(f => ({...f, busca: e.target.value}))} placeholder="Procurar lote, máquina, cliente…" aria-label="Procurar" />
              </label>
              {(filtro.categoria || filtro.acao || filtro.usuario || filtro.busca) && <Button variant="ghost" icon="x" label="Limpar" onClick={() => setFiltro({categoria: null, acao: '', usuario: '', busca: ''})} />}
            </div>
          </div>
          <ListaPorDia key={JSON.stringify(filtro) + dias} itens={filtrados} vazio="Nenhuma ação com esses filtros no período." onPessoa={verPessoa} />
        </>
      )}

      {aba === 'apagados' && (
        <>
          <p className="adm-explica">Tudo o que foi apagado no período, com o registro completo de como estava. Abra uma linha para ver os dados que se perderam.</p>
          <ListaPorDia key={`apagados${dias}`} itens={apagados} vazio="Nada apagado no período." onPessoa={verPessoa} />
        </>
      )}

      {aba === 'pessoas' && <Pessoas acessos={naoAdmin} pessoas={pessoas} logs={logs} carregando={dados.carregando} onPessoa={verPessoa} onMudou={recarregar} />}

      {aba === 'erros' && (
        <section className="eg-card">
          <div className="eg-card-topo">
            <h3>Erros de gravação · 30 dias</h3>
            <small>Quando a tela mostrou "Não foi salvo" para alguém</small>
          </div>
          {dados.erros.length ? (
            <ul className="adm-erros">
              {dados.erros.map(e => (
                <li key={e.id}>
                  <span className="adm-hora">{dataHora(e.quando)}</span>
                  <span>
                    <b>{e.mensagem}</b>
                    <small>
                      {title(e.nome) || '—'}
                      {e.tela ? ` · tela ${e.tela}` : ''}
                    </small>
                    {e.detalhe && <code>{e.detalhe}</code>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="adm-ok">
              <Icon name="check" size={18} /> Nenhum erro de gravação nos últimos 30 dias.
            </div>
          )}
        </section>
      )}

      {aba === 'sistema' && <Sistema />}

      {aba === 'saude' && (
        <>
          <p className="adm-explica">Coisas nos dados que costumam indicar esquecimento ou lançamento errado. Clique para abrir o lote.</p>
          <Saude onLote={id => id && loteDe(id) && abrirLote(id)} />
        </>
      )}
    </main>
  );
}
