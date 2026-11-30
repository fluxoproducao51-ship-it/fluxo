import {useMemo, useState} from 'react';
import {AnimatePresence, motion} from 'framer-motion';
import {useStore} from '../state/store.jsx';
import {date, kg, materialDe, pct, title, today} from '../state/data.js';
import {parseKg} from '../ui/Dialog.jsx';
import {bagsParaMistura, ehMistura, proximaMistura} from '../state/mistura.js';
import {veAPagina} from '../state/perfis.js';
import {Button} from '../ui/Button.jsx';
import {Icon} from '../ui/Icon.jsx';
import {MaterialCode} from '../ui/MaterialCode.jsx';
import {SectionHeader} from '../ui/SectionHeader.jsx';
import {Status} from '../ui/Status.jsx';

const EASE_OUT = [0.16, 1, 0.3, 1];
// One color per source lot, in a fixed order; past six the rest fold into "outros".
const CORES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#6250d6'];
const OUTROS = '#a3abb5';

// What each source lot put into a mix, biggest first, at most six slices plus "outros".
function partes(itens) {
  const porLote = new Map();
  for (const i of itens) porLote.set(i.lote, (porLote.get(i.lote) ?? 0) + i.peso);
  const lista = [...porLote.entries()].map(([lote, peso]) => ({lote, peso})).sort((a, b) => b.peso - a.peso);
  const fatias = lista.slice(0, CORES.length).map((x, i) => ({...x, cor: CORES[i]}));
  const resto = lista.slice(CORES.length);
  if (resto.length) fatias.push({lote: `outros ${resto.length}`, peso: resto.reduce((s, x) => s + x.peso, 0), cor: OUTROS});
  return fatias;
}

function Proporcao({itens}) {
  const fatias = partes(itens);
  const total = fatias.reduce((s, i) => s + i.peso, 0) || 1;
  return (
    <>
      <div className="mix-bar">
        {fatias.map(f => (
          <motion.div key={f.lote} initial={{flexGrow: 0}} animate={{flexGrow: f.peso / total}} transition={{duration: 0.6, ease: EASE_OUT}} style={{background: f.cor}} title={`${f.lote}: ${kg(f.peso)}`} />
        ))}
      </div>
      <div className="mix-legend">
        {fatias.map(f => (
          <span key={f.lote}>
            <i style={{background: f.cor}} />
            {f.lote.startsWith('outros') ? f.lote : `Lote ${f.lote}`} · {kg(f.peso)} · {pct(f.peso / total).replace('+', '')}
          </span>
        ))}
      </div>
    </>
  );
}

function NovaMistura({onFechar}) {
  const {lotes, balances, cadastros, ativos, misturar, notify, perfil} = useStore();
  const fontes = useMemo(() => bagsParaMistura({lotes, balances}), [lotes, balances]);
  const rotas = cadastros.rotasMistura.filter(r => r.ativo);
  const sugerido = proximaMistura(lotes);
  const [marcados, setMarcados] = useState(() => new Set());
  const [pesos, setPesos] = useState({});
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState({numero: '', material: '', rotaId: rotas.length === 1 ? rotas[0].id : '', cliente: '', obs: ''});
  const [tentou, setTentou] = useState(false);
  const set = campo => e => setForm(f => ({...f, [campo]: e.target.value}));

  const q = busca.trim().toUpperCase();
  const visiveis = fontes.filter(f => !q || f.lote.lote.toUpperCase().includes(q) || (f.lote.cliente ?? '').includes(q) || f.bags.some(x => (x.material ?? '').includes(q)));
  const escolhidos = fontes.flatMap(f =>
    f.porPeso
      ? parseKg(pesos[f.lote.lote] ?? '')
        ? [{id: `${f.lote.lote}|peso`, lote: f.lote.lote, peso: parseKg(pesos[f.lote.lote]), material: materialDe(f.lote), loteObj: f.lote, porPeso: true}]
        : []
      : f.bags.filter(x => marcados.has(x.id)).map(x => ({...x, loteObj: f.lote}))
  );
  const acimaDoSaldo = fontes.filter(f => f.porPeso && (parseKg(pesos[f.lote.lote] ?? '') ?? 0) > f.saldo).map(f => f.lote.lote);
  const total = escolhidos.reduce((s, x) => s + x.peso, 0);
  const lotesUsados = [...new Set(escolhidos.map(x => x.lote))];
  const clientes = [...new Set(escolhidos.map(x => x.loteObj.cliente).filter(Boolean))];
  const cliente = form.cliente || (clientes.length === 1 ? clientes[0] : '');
  const numero = form.numero.trim().toUpperCase() || sugerido;
  const repetido = lotes.some(l => l.lote.toUpperCase() === numero);
  const rota = rotas.find(r => r.id === form.rotaId);
  const falta = [
    !escolhidos.length && 'marque os bags que entram',
    !form.material.trim() && 'material da mistura',
    !rota && 'rota da mistura',
    !cliente && 'cliente',
    repetido && `número ${numero} já existe`,
    acimaDoSaldo.length > 0 && `peso acima do saldo no lote ${acimaDoSaldo.join(', ')}`
  ].filter(Boolean);

  const alterna = lista =>
    setMarcados(m => {
      const novo = new Set(m);
      const todos = lista.every(x => novo.has(x.id));
      for (const x of lista) {
        if (todos) novo.delete(x.id);
        else novo.add(x.id);
      }
      return novo;
    });

  const criar = () => {
    setTentou(true);
    if (falta.length) return;
    const id = `mix-${Date.now()}`;
    const mat = form.material.trim().toUpperCase();
    const base = escolhidos[0].loteObj;
    const lote = {
      lote: numero,
      data: today(),
      cliente,
      materiais: [mat],
      nf: null,
      compra: base.compra,
      tipo: base.tipo,
      embalagem: 'BIG BAG',
      cor: null,
      conferente: perfil.nome.toUpperCase(),
      // Each bag taken from production is one bag of the mix, in the same order as the items.
      bags: escolhidos.map(x => x.peso),
      bagsMateriais: escolhidos.map(() => mat),
      pesoEntrada: total,
      pesoNF: null,
      status: null,
      inicial: null,
      rota: rota.etapas,
      rotaLog: [],
      galpao: base.galpao,
      novo: true,
      origem: {tipo: 'mistura', mistura: id, rota: rota.id}
    };
    misturar({
      mistura: {
        id,
        lote: numero,
        data: today(),
        material: mat,
        destino: 'processo',
        obs: form.obs.trim(),
        itens: escolhidos.map(x => (x.porPeso ? {lote: x.lote, peso: x.peso, material: x.material, de: 'estoque'} : {lote: x.lote, bag: x.id, n: x.n, peso: x.peso, material: x.material, de: 'estoque'}))
      },
      lote
    });
    notify({
      status: 'Mistura criada',
      title: `Lote ${numero} · ${title(mat)}`,
      detail: `${escolhidos.length} ${escolhidos.length === 1 ? 'bag' : 'bags'} de ${lotesUsados.length} ${lotesUsados.length === 1 ? 'lote' : 'lotes'} · ${kg(total)} · aguardando ${title(rota.etapas[0])}`,
      icon: 'layers',
      art: {seed: numero, material: mat, tipo: base.tipo}
    });
    onFechar();
  };

  return (
    <motion.section className="panel mix-nova" initial={{opacity: 0, y: -8}} animate={{opacity: 1, y: 0}} exit={{opacity: 0, y: -8, transition: {duration: 0.15}}} transition={{duration: 0.3, ease: EASE_OUT}}>
      <div className="mix-nova-topo">
        <div>
          <p className="label" style={{margin: 0}}>Nova mistura</p>
          <div style={{fontSize: 24, fontWeight: 600}}>Lote {numero}</div>
        </div>
        <Button variant="ghost" label="Cancelar" onClick={onFechar} />
      </div>

      <div className="mix-passo">
        <h3>
          <span>1</span> Bags prontos da produção
        </h3>
        {fontes.length > 3 && (
          <label className="search" style={{maxWidth: 420}}>
            <Icon name="search" size={16} />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar lote, cliente ou material" aria-label="Procurar lote" />
          </label>
        )}
        {!fontes.length && <div className="empty">Nenhum bag pronto no estoque da produção agora.</div>}
        <div className="mix-fontes">
          {visiveis.map(f => {
            const meus = f.porPeso ? escolhidos.filter(x => x.lote === f.lote.lote) : f.bags.filter(x => marcados.has(x.id));
            const todos = meus.length === f.bags.length;
            return (
              <div key={f.lote.lote} className={`mix-fonte ${meus.length ? 'on' : ''}`}>
                <div className="mix-fonte-topo">
                  <div>
                    <b className="mono">Lote {f.lote.lote}</b>
                    <span>
                      {title(f.lote.cliente)} · {[...new Set(f.bags.map(x => title(x.material)))].join(', ')} ·{' '}
                      {f.porPeso ? `${kg(f.saldo)} em estoque` : `${f.bags.length} ${f.bags.length === 1 ? 'bag pronto' : 'bags prontos'} · ${kg(f.bags.reduce((s, x) => s + x.peso, 0))}`}
                    </span>
                  </div>
                  {!f.porPeso && <Button size="sm" variant={todos ? 'secondary' : 'ghost'} label={todos ? 'Desmarcar todos' : 'Marcar todos'} onClick={() => alterna(f.bags)} />}
                </div>
                {f.porPeso ? (
                  <div className="mix-por-peso">
                    <label className="field">
                      <span>Quanto entra (kg)</span>
                      <input className="input" inputMode="numeric" value={pesos[f.lote.lote] ?? ''} onChange={e => setPesos(p => ({...p, [f.lote.lote]: e.target.value}))} placeholder={`até ${kg(f.saldo)}`} />
                    </label>
                    <button type="button" className="trail-link" onClick={() => setPesos(p => ({...p, [f.lote.lote]: String(f.saldo)}))}>
                      Tudo ({kg(f.saldo)})
                    </button>
                    <small>Este lote teve envio por peso, então entra por peso e não por bag.</small>
                  </div>
                ) : (
                  <div className="envio-bags-lista">
                    {f.bags.map(x => (
                      <label key={x.id} className={`envio-bag ${marcados.has(x.id) ? 'on' : ''}`}>
                        <input type="checkbox" checked={marcados.has(x.id)} onChange={() => alterna([x])} />
                        <b>Bag {x.n}</b>
                        <span>{title(x.material)}</span>
                        <span className="mono">{kg(x.peso)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {fontes.length > 0 && !visiveis.length && <div className="empty">Nenhum lote com "{busca.trim()}".</div>}
        </div>
      </div>

      {escolhidos.length > 0 && (
        <div className="mix-resumo">
          <div className="mix-resumo-topo">
            <span>
              <b>{escolhidos.length}</b> {escolhidos.length === 1 ? 'bag' : 'bags'} de <b>{lotesUsados.length}</b> {lotesUsados.length === 1 ? 'lote' : 'lotes'}
            </span>
            <b className="mono">{kg(total)}</b>
          </div>
          <Proporcao itens={escolhidos} />
        </div>
      )}

      <div className="mix-passo">
        <h3>
          <span>2</span> A mistura
        </h3>
        <div className="fields">
          <label className="field">
            <span>Material da mistura</span>
            <input className="input" list="mix-mat" value={form.material} onChange={set('material')} placeholder="Ex.: PP preto" />
            <datalist id="mix-mat">
              {ativos('materiais').map(m => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Rota da mistura</span>
            <select className="input" value={form.rotaId} onChange={set('rotaId')}>
              <option value="">{rotas.length ? 'Selecione' : 'Nenhuma rota de mistura'}</option>
              {rotas.map(r => (
                <option key={r.id} value={r.id}>
                  {title(r.nome)} · {r.etapas.map(title).join(' → ')}
                </option>
              ))}
            </select>
            {!rotas.length && (
              <small style={{color: 'var(--stop)'}}>
                Cadastre uma rota em {veAPagina(perfil, 'rotasmistura') ? 'Rotas mistura' : 'Cadastros › Rotas mistura'} primeiro.
              </small>
            )}
          </label>
          <label className="field">
            <span>Cliente</span>
            <select className="input" value={cliente} onChange={set('cliente')}>
              <option value="">Selecione</option>
              {[...new Set([...clientes, ...ativos('clientes')])].map(c => (
                <option key={c} value={c}>
                  {title(c)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Número do lote</span>
            <input className="input mono" value={form.numero} onChange={set('numero')} placeholder={sugerido} />
          </label>
          <label className="field wide">
            <span>Observação</span>
            <input className="input" value={form.obs} onChange={set('obs')} placeholder="Motivo da mistura, cor alvo…" />
          </label>
        </div>
        {rota && (
          <ol className="rota-flow" style={{marginTop: 12}}>
            {rota.etapas.map((e, i) => (
              <li key={i}>
                <span className="rota-n">{i + 1}</span>
                {title(e)}
              </li>
            ))}
            <li className="end">
              <span className="rota-n">
                <Icon name="truck" size={11} />
              </span>
              Estoque da mistura
            </li>
          </ol>
        )}
      </div>

      <div className="mix-nova-rodape">
        <p className="wiz-note" style={{margin: 0}}>
          Ao criar, os bags marcados saem do estoque da produção e ficam aguardando {rota ? title(rota.etapas[0]) : 'a primeira máquina da rota'}.
        </p>
        <div style={{display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap'}}>
          {tentou && falta.length > 0 && <span className="wiz-err">Falta: {falta.join(', ')}.</span>}
          <Button variant="primary" size="lg" icon="layers" label="Criar mistura" onClick={criar} />
        </div>
      </div>
    </motion.section>
  );
}

export function Misturas() {
  const {misturas, lotes, balances, statusDe, abrirLote, cadastros} = useStore();
  const [aberta, setAberta] = useState(false);
  const lotesMistura = lotes.filter(ehMistura).sort((a, b) => b.data.localeCompare(a.data) || b.lote.localeCompare(a.lote));
  const rotaDe = l => cadastros.rotasMistura.find(r => r.id === l.origem.rota);

  return (
    <main className="page" style={{gap: 28}}>
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap'}}>
        <div>
          <h1 className="page-title">Misturas</h1>
          <p className="page-sub">Junte bags prontos de vários lotes da produção num lote de mistura, que segue a sua rota de mistura.</p>
        </div>
        {!aberta && <Button variant="primary" size="lg" icon="plus" label="Nova mistura" onClick={() => setAberta(true)} />}
      </div>

      <AnimatePresence>{aberta && <NovaMistura onFechar={() => setAberta(false)} />}</AnimatePresence>

      <section>
        <SectionHeader title="Lotes de mistura" />
        <div className="mix-grid">
          {lotesMistura.map(l => {
            const mix = misturas.find(m => m.id === l.origem.mistura);
            const b = balances.get(l.lote);
            const rota = rotaDe(l);
            return (
              <button key={l.lote} type="button" className="mix-card" onClick={() => abrirLote(l.lote)}>
                <div style={{display: 'flex', gap: 14, alignItems: 'center'}}>
                  <span className="chart-thumb">
                    <MaterialCode material={l.materiais[0]} />
                  </span>
                  <div style={{flex: 1, minWidth: 0}}>
                    <div style={{fontSize: 20, fontWeight: 600}}>
                      Lote {l.lote} <Status value={statusDe(l)} short />
                    </div>
                    <div style={{color: 'var(--muted)', fontSize: 14}}>
                      {title(l.materiais[0])} · {title(l.cliente)} · {date(l.data)}
                      {rota ? ` · rota ${title(rota.nome)}` : ''}
                    </div>
                  </div>
                  <b style={{fontSize: 18}}>{kg(b?.entrada ?? 0)}</b>
                </div>
                {mix && (
                  <div style={{marginTop: 14}}>
                    <Proporcao itens={mix.itens} />
                  </div>
                )}
                {b && (
                  <div className="mix-andamento">
                    {b.pend > 0 && <span>{kg(b.pend)} aguardando{b.proxima >= 0 ? ` ${title(b.rota[b.proxima])}` : ''}</span>}
                    {b.maquina > 0 && <span>{kg(b.maquina)} em máquina</span>}
                    {b.est > 0 && <span>{kg(b.est)} pronto</span>}
                    {b.enviado > 0 && <span>{kg(b.enviado)} enviado</span>}
                  </div>
                )}
                {mix?.obs && <p className="trail-note" style={{marginBottom: 0}}>{mix.obs}</p>}
              </button>
            );
          })}
          {!lotesMistura.length && <div className="empty">Nenhuma mistura ainda.</div>}
        </div>
      </section>
    </main>
  );
}
