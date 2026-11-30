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
  {id: 'saude', rotulo: 'Saúde dos dados', icone: 'check'}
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
  if (r.tabela === 'devolucoes') return 'recebimento';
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
  return v.lote ?? v.bags?.[0]?.lote ?? null;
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
              <small>Versão {VERSION} · atualizado {dados.quando ? haQuanto(dados.quando) : '—'}</small>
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

      {aba === 'pessoas' && (
        <section className="eg-card">
          <div className="eg-card-topo">
            <h3>Pessoas ({naoAdmin.length})</h3>
            <small>Ações e exclusões no período escolhido</small>
          </div>
          <div className="dtable-wrap">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Pessoa</th>
                  <th>Função</th>
                  <th>Usou por último</th>
                  <th>Último login</th>
                  <th>Aparelho</th>
                  <th className="n">Ações</th>
                  <th className="n">Apagou</th>
                </tr>
              </thead>
              <tbody>
                {naoAdmin.map(u => {
                  const p = pessoas.find(x => x.usuario === u.id);
                  const recente = u.ultimo_uso && Date.now() - Date.parse(u.ultimo_uso) < 15 * 60000;
                  return (
                    <tr key={u.id} onClick={() => verPessoa(u.id)} style={{cursor: p ? 'pointer' : 'default'}}>
                      <td>
                        <span className="adm-pessoa">
                          <span className={`adm-online ${recente ? 'on' : ''}`} title={recente ? 'Usando agora' : ''} />
                          <span>
                            <b>{title(u.nome) || '—'}</b>
                            <small>{u.email}</small>
                          </span>
                        </span>
                      </td>
                      <td>{u.papel ? PERFIS[u.papel]?.cargo ?? u.papel : <span className="adm-sem">Sem acesso</span>}</td>
                      <td>{haQuanto(u.ultimo_uso)}</td>
                      <td>{dataHora(u.ultimo_login)}</td>
                      <td>{aparelho(u.aparelho)}</td>
                      <td className="n">{p?.total ?? '—'}</td>
                      <td className="n">{p?.apagou ? <b style={{color: '#c81e1e'}}>{p.apagou}</b> : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!dados.acessos.length && !dados.carregando && <p className="eg-vazio">Lista de acessos indisponível.</p>}
        </section>
      )}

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

      {aba === 'saude' && (
        <>
          <p className="adm-explica">Coisas nos dados que costumam indicar esquecimento ou lançamento errado. Clique para abrir o lote.</p>
          <Saude onLote={id => id && loteDe(id) && abrirLote(id)} />
        </>
      )}
    </main>
  );
}
