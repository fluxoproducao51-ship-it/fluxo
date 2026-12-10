import {useEffect, useMemo, useRef, useState} from 'react';
import {motion} from 'framer-motion';
import {useStore} from '../state/store.jsx';
import {hours, kg, materialDe, nomeVolume, pct, slug, title} from '../state/data.js';
import {horasLiquidas} from '../state/balance.js';
import {rotaDoBag, tempoNaMaquina} from '../state/bags.js';
import {areaDoLote} from '../state/mistura.js';
import {pode} from '../state/perfis.js';
import {CacambasAguardando} from '../ui/Ensacar.jsx';
import {MoverBags} from '../ui/MoverBags.jsx';
import {Button} from '../ui/Button.jsx';
import {parseKg} from '../ui/Dialog.jsx';
import {Icon} from '../ui/Icon.jsx';
import {Corpo, EASE_OUT, Passos, Rodape} from '../ui/Wizard.jsx';

const n = text => parseKg(text) ?? 0;
const localDate = iso => new Date(iso).toLocaleDateString('sv-SE');
const localTime = iso => new Date(iso).toTimeString().slice(0, 5);
const agoraISO = () => new Date().toISOString();

// Bags waiting for a machine, from every bag-model lot.
function useBagsNaFila() {
  const {lotes, balances, naArea, area} = useStore();
  return useMemo(() => {
    const porMaquina = new Map();
    for (const l of lotes) {
      const b = balances.get(l.lote);
      if (!b?.porBag || !naArea(l)) continue;
      for (const s of b.steps) {
        if (!s.setor) continue;
        for (const bag of s.bags) porMaquina.set(s.setor, [...(porMaquina.get(s.setor) ?? []), {...bag, loteObj: l}]);
      }
    }
    return porMaquina;
  }, [lotes, balances, area]);
}

const entradaDe = (bag, operador) => ({
  bag: bag.id,
  lote: bag.lote,
  n: bag.n,
  i: bag.i,
  material: bag.material,
  etapa: bag.etapa,
  peso: bag.peso,
  entrada: agoraISO(),
  operador
});

function OperadorCampo({valor, onChange}) {
  const {perfil, ativos} = useStore();
  return (
    <label className="field" style={{maxWidth: 420}}>
      <span>Operador</span>
      {perfil.tipo === 'producao' ? (
        <input className="input" value={title(valor)} readOnly aria-readonly="true" />
      ) : (
        <select className="input" value={valor} onChange={e => onChange(e.target.value)}>
          <option value="">Selecione</option>
          {[...new Set([...ativos('operadores'), perfil.nome.toUpperCase()])].map(o => (
            <option key={o} value={o}>
              {title(o)}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}

// The bags waiting for one machine, grouped by lot. Only one material can go in at a time.
function EscolherBags({bags, marcados, onMarcar, material, idade}) {
  const grupos = useMemo(() => {
    const m = new Map();
    for (const bag of bags) m.set(bag.lote, [...(m.get(bag.lote) ?? []), bag]);
    return [...m.entries()];
  }, [bags]);
  return (
    <div className="escolher-bags">
      {grupos.map(([lote, lista]) => {
        const l = lista[0].loteObj;
        const nome = nomeVolume(l.embalagem);
        const livres = lista.filter(x => !material || x.material === material);
        const todos = livres.length > 0 && livres.every(x => marcados.has(x.id));
        return (
          <div key={lote} className="escolher-lote">
            <div className="escolher-lote-topo">
              <b className="mono">Lote {lote}</b>
              <span>
                {title(l.cliente)} · {lista.length} {nomeVolume(l.embalagem, lista.length).toLowerCase()} aguardando
                {idade ? ` · ${chegou(l.data)}` : ''}
              </span>
              {livres.length > 1 && (
                <button type="button" className="trail-link" onClick={() => onMarcar(livres, !todos)}>
                  {todos ? 'Desmarcar todos' : 'Marcar todos'}
                </button>
              )}
            </div>
            <div className="escolher-grade">
              {lista.map(bag => {
                const outro = material && bag.material !== material;
                return (
                  <label key={bag.id} className={`escolher-bag ${marcados.has(bag.id) ? 'on' : ''} ${outro ? 'off' : ''}`} title={outro ? `Material diferente: ${title(bag.material)}` : undefined}>
                    <input type="checkbox" checked={marcados.has(bag.id)} disabled={outro} onChange={() => onMarcar([bag], !marcados.has(bag.id))} />
                    <span>
                      {nome} {bag.n}
                    </span>
                    <b>{kg(bag.peso)}</b>
                    <small>{title(bag.material)}</small>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function useMarcados() {
  const [marcados, setMarcados] = useState(() => new Set());
  const marcar = (lista, sim) =>
    setMarcados(atual => {
      const novo = new Set(atual);
      for (const x of lista) {
        if (sim) novo.add(x.id);
        else novo.delete(x.id);
      }
      return novo;
    });
  return [marcados, marcar, setMarcados];
}

/* ---------- Start a process: one screen ---------- */

const diasDesde = data => Math.max(0, Math.round((Date.parse(new Date().toLocaleDateString('sv-SE')) - Date.parse(data)) / 86400000));
const chegou = data => {
  const d = diasDesde(data);
  return d === 0 ? 'chegou hoje' : d === 1 ? 'chegou ontem' : `chegou há ${d} dias`;
};

// Lots from before production by bag still waiting at a machine: they go in by weight.
function useLegadosNaFila() {
  const {lotes, balances, naArea, area} = useStore();
  return useMemo(() => {
    const porMaquina = new Map();
    for (const l of lotes) {
      const b = balances.get(l.lote);
      if (!b?.aberto || b.porBag || b.processo || b.pend <= 0 || !naArea(l)) continue;
      b.steps.forEach((s, i) => {
        if (s.setor && s.pend > 0) porMaquina.set(s.setor, [...(porMaquina.get(s.setor) ?? []), {lote: l, etapa: i, pend: s.pend}]);
      });
    }
    return porMaquina;
  }, [lotes, balances, area]);
}

export function IniciarBags({maquina, setMaquina, inicial, onIniciado}) {
  const {perfil, iniciar, notify, balances, lotes, abertosArea: abertos, abertos: todosAbertos, ativos, naArea, area} = useStore();
  const naFila = useBagsNaFila();
  const legados = useLegadosNaFila();
  const [marcados, marcar, setMarcados] = useMarcados();
  const [material, setMaterial] = useState(null);
  const [operador, setOperador] = useState(perfil.tipo === 'producao' ? perfil.nome.toUpperCase() : '');
  const [erro, setErro] = useState(null);
  const [adicionarEm, setAdicionarEm] = useState(null);
  const [legado, setLegado] = useState(null);
  const [movendo, setMovendo] = useState(false);

  // Machines worth showing: something waits there, something runs there, or it is this tablet's machine.
  const maquinas = useMemo(() => {
    const nomes = new Set([...naFila.keys(), ...legados.keys(), ...abertos.map(p => p.setor), ...(maquina ? [maquina] : [])]);
    return [...nomes].sort((a, b) => a.localeCompare(b)).map(nome => ({
      nome,
      bags: naFila.get(nome) ?? [],
      legados: legados.get(nome) ?? [],
      rodando: abertos.filter(p => p.setor === nome)
    }));
  }, [naFila, legados, abertos, maquina]);
  const atual = maquinas.find(m => m.nome === maquina) ?? null;
  // One physical machine can sit in a production route and in a mixing route: busy in one area is busy.
  const naOutraArea = atual ? todosAbertos.filter(p => p.setor === atual.nome && !abertos.includes(p)) : [];
  const materiais = useMemo(() => {
    const cont = new Map();
    for (const x of atual?.bags ?? []) cont.set(x.material, (cont.get(x.material) ?? 0) + 1);
    return [...cont.entries()].sort((a, b) => b[1] - a[1]);
  }, [atual]);
  const materialAtivo = material && materiais.some(([m]) => m === material) ? material : materiais[0]?.[0] ?? null;
  const visiveis = (atual?.bags ?? []).filter(x => x.material === materialAtivo).sort((a, b) => a.loteObj.data.localeCompare(b.loteObj.data) || a.lote.localeCompare(b.lote) || a.n - b.n);
  const escolhidos = visiveis.filter(x => marcados.has(x.id));
  const total = escolhidos.reduce((s, x) => s + x.peso, 0);
  const semRota = lotes.filter(l => naArea(l) && balances.get(l.lote)?.porBag && balances.get(l.lote).steps.some(st => !st.setor && st.bags.length)).map(l => l.lote);

  const escolherMaquina = nome => {
    setMaquina(nome);
    setMarcados(new Set());
    setMaterial(null);
    setErro(null);
  };

  // Coming from a lot's "Iniciar processo" button: its area, machine and bags come chosen.
  const {loteDe, setArea} = useStore();
  const aplicado = useRef(false);
  useEffect(() => {
    if (!inicial || aplicado.current || !loteDe(inicial)) return;
    if (!naArea(inicial)) return setArea(areaDoLote(loteDe(inicial)));
    aplicado.current = true;
    for (const [m, lista] of naFila) {
      const doLote = lista.filter(x => x.lote === inicial);
      if (!doLote.length) continue;
      setMaquina(m);
      setMaterial(doLote[0].material);
      marcar(doLote.filter(x => x.material === doLote[0].material), true);
      return;
    }
  }, [area]);

  const comecar = () => {
    if (!escolhidos.length) return setErro('Marque os bags que vão entrar na máquina.');
    if (!operador.trim()) return setErro('Informe o operador.');
    const quem = operador.trim().toUpperCase();
    const bags = escolhidos.map(x => entradaDe(x, quem));
    const primeiro = escolhidos[0];
    const rotaLote = balances.get(primeiro.lote).rota;
    iniciar({id: `pr-${Date.now()}`, lote: primeiro.lote, etapa: Math.max(0, rotaLote.indexOf(maquina)), setor: maquina, usado: total, operador: quem, bags});
    const lotesNoProcesso = [...new Set(bags.map(e => e.lote))];
    notify({
      status: `Processo iniciado às ${localTime(agoraISO())}`,
      title: `${title(maquina)} · ${bags.length} ${bags.length === 1 ? 'bag' : 'bags'}`,
      detail: `${kg(total)} · ${lotesNoProcesso.length === 1 ? `lote ${lotesNoProcesso[0]}` : `lotes ${lotesNoProcesso.join(', ')}`} · ${title(quem)}`,
      icon: 'play'
    });
    setMarcados(new Set());
    setErro(null);
    onIniciado();
  };

  return (
    <section className="iniciar">
      {area === 'producao' && <CacambasAguardando />}
      {area === 'producao' && pode(perfil, 'moverBag') && (
        <div className="iniciar-mover">
          <button type="button" className="trail-link" onClick={() => setMovendo(true)}>
            <Icon name="refresh" size={13} /> Mover bag de um lote para outro
          </button>
        </div>
      )}
      {movendo && <MoverBags onClose={() => setMovendo(false)} />}
      <div className="iniciar-maquinas">
        {maquinas.map(m => (
          <button key={m.nome} type="button" className={`iniciar-maquina ${maquina === m.nome ? 'on' : ''}`} onClick={() => escolherMaquina(m.nome)}>
            <b>{title(m.nome)}</b>
            <span>
              {m.bags.length ? `${m.bags.length} ${m.bags.length === 1 ? 'bag' : 'bags'} aguardando` : m.legados.length ? 'lote por peso' : 'nada aguardando'}
            </span>
            {m.rodando.length > 0 && <small className={m.rodando.some(p => p.pausas.some(x => !x.fim)) ? 'parada' : ''}>{m.rodando.some(p => p.pausas.some(x => !x.fim)) ? 'parada' : 'rodando'}</small>}
          </button>
        ))}
        {!maquinas.length && <div className="empty">{area === 'mistura' ? 'Nenhuma mistura aguardando máquina agora. As misturas são montadas em Misturas.' : 'Nenhum bag aguardando máquina agora.'}</div>}
      </div>

      {!atual && maquinas.length > 0 && <p className="iniciar-dica">Escolha a máquina em que o material vai entrar.</p>}

      {atual && (
        <>
          {atual.rodando.map(p => (
            <div key={p.id} className="iniciar-rodando">
              <Icon name="alert" size={16} />
              <span>
                <b>{title(atual.nome)} já está rodando</b>{' '}
                {p.bags ? `com ${p.bags.length} ${p.bags.length === 1 ? 'bag' : 'bags'} de ${title(p.bags[0]?.material)}` : `com o lote ${p.lote}`} desde {localTime(p.inicio)} · {title(p.operador)}.
                {p.bags ? ' Para colocar mais bags nesta mesma máquina, adicione ao processo.' : ''}
              </span>
              {p.bags && <Button variant="primary" icon="plus" label="Adicionar bags a este processo" onClick={() => setAdicionarEm(p)} />}
            </div>
          ))}

          {naOutraArea.map(p => (
            <div key={p.id} className="iniciar-rodando">
              <Icon name="alert" size={16} />
              <span>
                <b>
                  {title(atual.nome)} está rodando na {area === 'mistura' ? 'produção' : 'mistura'}
                </b>{' '}
                {p.bags ? `com ${p.bags.length} ${p.bags.length === 1 ? 'bag' : 'bags'} do lote ${[...new Set(p.bags.map(e => e.lote))].join(', ')}` : `com o lote ${p.lote}`} desde {localTime(p.inicio)} · {title(p.operador)}. Finalize aquele processo antes de iniciar este.
              </span>
            </div>
          ))}

          {materiais.length > 1 && (
            <div className="iniciar-materiais">
              <span>Material</span>
              {materiais.map(([m, q]) => (
                <button
                  key={m}
                  type="button"
                  className={`iniciar-material ${materialAtivo === m ? 'on' : ''}`}
                  onClick={() => {
                    setMaterial(m);
                    setMarcados(new Set());
                    setErro(null);
                  }}
                >
                  {title(m)} · {q} {q === 1 ? 'bag' : 'bags'}
                </button>
              ))}
              <small>Um processo leva um material só.</small>
            </div>
          )}

          {visiveis.length > 0 && <EscolherBags bags={visiveis} marcados={marcados} onMarcar={marcar} idade />}

          {atual.legados.map(x => (
            <button key={x.lote.lote} type="button" className="iniciar-legado" onClick={() => setLegado(x)}>
              <b className="mono">Lote {x.lote.lote}</b>
              <span className="tag">por peso</span>
              <span>
                {title(materialDe(x.lote))} · {title(x.lote.cliente)} · {chegou(x.lote.data)}
              </span>
              <span className="iniciar-legado-kg">{kg(x.pend)} aguardando</span>
            </button>
          ))}

          {!visiveis.length && !atual.legados.length && <div className="empty">Nada aguardando {title(atual.nome)} agora.</div>}
          {semRota.length > 0 && (
            <p className="wiz-note">
              <Icon name="alert" size={13} /> {semRota.length === 1 ? 'O lote' : 'Os lotes'} {semRota.join(', ')} {semRota.length === 1 ? 'ainda não tem' : 'ainda não têm'} rota: avise o PCP.
            </p>
          )}

          {visiveis.length > 0 && (
            <div className="iniciar-barra">
              <div className="iniciar-resumo">
                <b>
                  {escolhidos.length} {escolhidos.length === 1 ? 'bag' : 'bags'}
                </b>
                <span>
                  {kg(total)} · {title(materialAtivo)}
                </span>
              </div>
              <div className="iniciar-operador">
                {perfil.tipo === 'producao' ? (
                  <span>
                    Operador <b>{title(operador)}</b>
                  </span>
                ) : (
                  <select className="input" value={operador} onChange={e => setOperador(e.target.value)} aria-label="Operador">
                    <option value="">Operador</option>
                    {[...new Set([...ativos('operadores'), perfil.nome.toUpperCase()])].map(o => (
                      <option key={o} value={o}>
                        {title(o)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {erro && <span className="wiz-err">{erro}</span>}
              <Button
                variant="primary"
                size="lg"
                icon="play"
                label={naOutraArea.length ? `${title(atual.nome)} ocupada` : escolhidos.length ? `Iniciar ${title(atual.nome)}` : 'Marque os bags'}
                disabled={!escolhidos.length || naOutraArea.length > 0}
                onClick={comecar}
              />
            </div>
          )}
        </>
      )}

      {adicionarEm && <AdicionarBags proc={adicionarEm} onClose={() => setAdicionarEm(null)} />}
      {legado && <IniciarPorPeso item={legado} setor={atual?.nome} onClose={() => setLegado(null)} onIniciado={onIniciado} />}
    </section>
  );
}

// A lot from before bags: how much of its weight goes into the machine.
function IniciarPorPeso({item, setor, onClose, onIniciado}) {
  const {perfil, iniciar, notify} = useStore();
  const [usado, setUsado] = useState(String(item.pend));
  const [operador, setOperador] = useState(perfil.tipo === 'producao' ? perfil.nome.toUpperCase() : '');
  const [erro, setErro] = useState(null);
  useEffect(() => {
    const key = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const confirmar = () => {
    const q = n(usado);
    if (!q) return setErro('Informe quanto vai entrar na máquina.');
    if (q > item.pend) return setErro(`Só há ${kg(item.pend)} aguardando.`);
    if (!operador.trim()) return setErro('Informe o operador.');
    const quem = operador.trim().toUpperCase();
    iniciar({id: `pr-${Date.now()}`, lote: item.lote.lote, etapa: item.etapa, setor, usado: q, operador: quem});
    notify({status: `Processo iniciado às ${localTime(agoraISO())}`, title: `Lote ${item.lote.lote} · ${title(setor)}`, detail: `${kg(q)} na máquina · ${title(quem)}`, icon: 'play'});
    onClose();
    onIniciado();
  };
  return (
    <>
      <div className="sheet-veil" style={{zIndex: 70}} onClick={onClose} />
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Iniciar lote por peso">
        <p className="label" style={{margin: 0}}>Lote do modelo antigo · por peso</p>
        <h2 className="wiz-q" style={{margin: '4px 0 0'}}>
          Lote {item.lote.lote} na {title(setor)}
        </h2>
        <p className="page-sub">Este lote começou antes da produção por bag e termina por peso. Aguardando: {kg(item.pend)}.</p>
        <div style={{position: 'relative', maxWidth: 360, marginTop: 14}}>
          <input className="input scale-input" inputMode="numeric" value={usado} onChange={e => setUsado(e.target.value)} autoFocus />
          <span className="scale-unit">kg</span>
        </div>
        <div style={{marginTop: 14}}>
          <OperadorCampo valor={operador} onChange={setOperador} />
        </div>
        <div className="wiz-foot" style={{marginTop: 16}}>
          <Button variant="secondary" size="lg" label="Voltar" onClick={onClose} />
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
            {erro && <span className="wiz-err">{erro}</span>}
            <Button variant="primary" size="lg" icon="play" label="Iniciar agora" onClick={confirmar} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------- Bags inside a running process ---------- */

export function BagsDoProcesso({proc, podeMexer}) {
  const {retirarBag, notify, loteDe} = useStore();
  const [retirando, setRetirando] = useState(null);
  const [finalizando, setFinalizando] = useState(null);
  const t = useAgora();
  return (
    <div className="proc-bags">
      <p className="label">
        Bags na máquina · {proc.bags.length} · {kg(proc.usado)}
      </p>
      <div className="proc-bags-lista">
        {[...proc.bags]
          .sort((a, b) => a.entrada.localeCompare(b.entrada))
          .map(e => (
            <div key={e.bag} className="proc-bag">
              <b>
                Bag {e.n} · lote {e.lote}
              </b>
              <span>
                {kg(e.peso)} · {title(e.material)}
              </span>
              <small>
                entrou {localTime(e.entrada)} · {title(e.operador)} · {hours(tempoNaMaquina(e.entrada, null, proc.pausas, t))}
              </small>
              {loteDe(e.lote)?.bagsOrigem?.[e.i] && (
                <small className="bag-origem">
                  Veio do lote {loteDe(e.lote).bagsOrigem[e.i].deLote}, bag {loteDe(e.lote).bagsOrigem[e.i].deBag + 1}
                </small>
              )}
              {podeMexer && (
                <Button size="sm" variant="primary" icon="check" className="proc-bag-fim" label="Finalizar este bag" onClick={() => setFinalizando(e)} />
              )}
              {podeMexer &&
                proc.bags.length > 1 &&
                (retirando === e.bag ? (
                  <span className="bag-acoes">
                    <Button
                      size="sm"
                      variant="primary"
                      label="Sim, retirar"
                      onClick={() => {
                        retirarBag(proc.id, e.bag);
                        setRetirando(null);
                        notify({status: 'Bag retirado da máquina', title: `Bag ${e.n} · lote ${e.lote}`, detail: `${kg(e.peso)} voltaram para a fila de ${title(proc.setor)}`, icon: 'refresh'});
                      }}
                    />
                    <Button size="sm" label="Não" onClick={() => setRetirando(null)} />
                  </span>
                ) : (
                  <button type="button" className="bag-link" onClick={() => setRetirando(e.bag)}>
                    Retirar (entrou por engano)
                  </button>
                ))}
            </div>
          ))}
      </div>
      {finalizando && <FinalizarUmBag proc={proc} entrada={finalizando} onClose={() => setFinalizando(null)} />}
    </div>
  );
}

// Each separated material becomes a new lot linked to the lot it came from. Lines of the same
// material and destination make one child lot, with one bag per line. `restante` is the rest of the
// route, which a child may follow instead of going to stock.
function lotesFilhos({itens, lote, proc, restante, usados, apontamento}) {
  const grupos = new Map();
  for (const it of itens) {
    const segue = it.destino === 'rota' && restante.length > 0;
    const chave = `${it.material}|${segue}`;
    const g = grupos.get(chave) ?? {material: it.material, segue, pesos: []};
    g.pesos.push(n(it.peso));
    grupos.set(chave, g);
  }
  const filhos = [];
  const separacao = [...grupos.values()].map(({material, segue, pesos}) => {
    let code = `${lote.lote}-${slug(material)}`;
    for (let j = 2; usados.has(code); j++) code = `${lote.lote}-${slug(material)}${j}`;
    usados.add(code);
    const peso = pesos.reduce((s, x) => s + x, 0);
    filhos.push({
      lote: code,
      data: localDate(proc.inicio),
      cliente: lote.cliente,
      materiais: [material],
      nf: null,
      compra: lote.compra,
      tipo: lote.tipo,
      embalagem: lote.embalagem,
      cor: lote.cor,
      conferente: proc.operador,
      bags: pesos,
      bagsMateriais: pesos.map(() => material),
      pesoEntrada: peso,
      pesoNF: null,
      status: null,
      inicial: segue ? 'pendente' : 'estoque',
      rota: segue ? restante : [],
      rotaLog: [],
      galpao: lote.galpao,
      origem: {tipo: 'separacao', pai: lote.lote, apontamento}
    });
    return {material, peso, bags: pesos.length, lote: code, destino: segue ? 'rota' : 'estoque'};
  });
  return {filhos, separacao};
}

const ITEM_VAZIO = {material: '', peso: '', destino: 'estoque'};

// The materials a machine split a load into, each with its weight and where it goes next. Like the
// receiving screen: say how many came out, pick one material for all, then change any line.
function ItensSeparacao({itens, setItens, proxima, lote}) {
  const {ativos} = useStore();
  const opcoesMaterial = ativos('materiais');
  const setItem = (i, key, v) => setItens(list => list.map((it, j) => (j === i ? {...it, [key]: v} : it)));
  const todosIguais = campo => (itens.every(it => it[campo] === itens[0][campo]) ? itens[0][campo] : '');
  const mudarQuantidade = texto => {
    const qtd = Math.min(100, Math.max(1, Number(texto.replace(/\D/g, '')) || 1));
    setItens(list => (qtd <= list.length ? list.slice(0, qtd) : [...list, ...Array.from({length: qtd - list.length}, () => ({...ITEM_VAZIO, material: todosIguais('material'), destino: todosIguais('destino') || 'estoque'}))]));
  };
  const grupos = new Set(itens.filter(it => it.material).map(it => `${it.material}|${it.destino}`)).size;
  return (
    <div className="split-rows" style={{marginTop: 0}}>
      <div className="split-todos">
        <label className="field">
          <span>Quantidade</span>
          <input className="input" inputMode="numeric" value={itens.length} onChange={e => mudarQuantidade(e.target.value)} onFocus={e => e.target.select()} />
        </label>
        <label className="field">
          <span>Material de todos</span>
          <select className="input" value={todosIguais('material')} onChange={e => setItens(list => list.map(it => ({...it, material: e.target.value})))}>
            <option value="">{itens.length > 1 && !todosIguais('material') && itens.some(it => it.material) ? 'Vários' : 'Selecione'}</option>
            {opcoesMaterial.map(m => (
              <option key={m} value={m}>
                {title(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Destino de todos</span>
          <select className="input" value={todosIguais('destino')} onChange={e => setItens(list => list.map(it => ({...it, destino: e.target.value})))}>
            {!todosIguais('destino') && <option value="">Vários</option>}
            <option value="estoque">Vai para o estoque</option>
            {proxima && <option value="rota">Segue para {title(proxima)}</option>}
          </select>
        </label>
      </div>
      {itens.map((it, i) => (
        <div key={i} className="split-row">
          <select className="input" value={it.material} onChange={e => setItem(i, 'material', e.target.value)} aria-label={`Material da linha ${i + 1}`}>
            <option value="">Material</option>
            {opcoesMaterial.map(m => (
              <option key={m} value={m}>
                {title(m)}
              </option>
            ))}
          </select>
          <input
            className="input"
            inputMode="numeric"
            placeholder="kg"
            value={it.peso}
            aria-label={`Peso da linha ${i + 1}`}
            onChange={e => setItem(i, 'peso', e.target.value)}
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const prox = e.currentTarget.closest('.split-row').nextElementSibling?.querySelector('input');
              if (prox) prox.focus();
              else e.currentTarget.blur();
            }}
          />
          <select className="input" value={it.destino} onChange={e => setItem(i, 'destino', e.target.value)} aria-label={`Destino da linha ${i + 1}`}>
            <option value="estoque">Vai para o estoque</option>
            {proxima && <option value="rota">Segue para {title(proxima)}</option>}
          </select>
          <Button variant="ghost" className="icon" icon="x" aria-label="Remover" disabled={itens.length === 1} onClick={() => setItens(list => list.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div>
        <Button variant="secondary" size="sm" icon="plus" label="Adicionar material" onClick={() => setItens(list => [...list, {...ITEM_VAZIO, material: todosIguais('material'), destino: todosIguais('destino') || 'estoque'}])} />
      </div>
      <p className="wiz-note">
        Linhas do mesmo material e destino viram um lote filho, com um bag para cada linha, ligado ao lote {lote}.
        {grupos > 0 && ` Vão ser criados ${grupos} ${grupos === 1 ? 'lote filho' : 'lotes filhos'}.`}
      </p>
    </div>
  );
}

function ChaveSeparou({ligada, onChange}) {
  return (
    <label className="toggle" style={{marginBottom: 16}}>
      <input type="checkbox" checked={ligada} onChange={e => onChange(e.target.checked)} />
      <span className="toggle-track">
        <span className="toggle-thumb" />
      </span>
      A máquina separou o material em outros tipos
    </label>
  );
}

// One bag leaves the machine with its own weight; the others keep running. The last one closes the process.
function FinalizarUmBag({proc, entrada, onClose}) {
  const {loteDe, balances, ativos, sairBag, finalizar, notify, lotes} = useStore();
  const lote = loteDe(entrada.lote);
  const rota = lote ? rotaDoBag(lote, entrada.i) : [];
  const proxima = rota[entrada.etapa + 1] ?? null;
  const tiposPerda = ativos('tiposPerda');
  const [saida, setSaida] = useState('');
  const [separa, setSepara] = useState(false);
  const [itens, setItens] = useState([{...ITEM_VAZIO}]);
  const [perdas, setPerdas] = useState({});
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState(null);
  const ultimo = proc.bags.length === 1;
  const saiu = separa ? itens.reduce((s, it) => s + n(it.peso), 0) : n(saida);
  const quebra = saiu ? Math.max(0, entrada.peso - saiu) : 0;
  const somaPerdas = tiposPerda.reduce((s, t) => s + n(perdas[t]), 0);
  useEffect(() => {
    const key = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const confirmar = () => {
    if (separa && itens.some(it => !it.material || !n(it.peso))) return setErro('Complete material e peso de cada separação.');
    if (!saiu) return setErro('Informe o peso de saída do bag.');
    if (saiu > entrada.peso) return setErro(`Saiu mais do que entrou (${kg(entrada.peso)}).`);
    if (somaPerdas > quebra) return setErro(`As perdas somam ${kg(somaPerdas)}, mas a quebra foi de ${kg(quebra)}.`);
    const fim = agoraISO();
    const id = `ap-${Date.now()}`;
    const {filhos, separacao} = separa
      ? lotesFilhos({itens, lote, proc, restante: rota.slice(entrada.etapa + 1), usados: new Set(lotes.map(l => l.lote)), apontamento: id})
      : {filhos: [], separacao: undefined};
    const ap = {
      id,
      lote: entrada.lote,
      etapa: Math.max(0, (balances.get(entrada.lote)?.rota ?? []).indexOf(proc.setor)),
      setor: proc.setor,
      data: localDate(proc.inicio),
      inicio: localTime(proc.inicio),
      fim: localTime(fim),
      // Running time of the machine so far: the process may go on with other bags.
      horas: horasLiquidas(proc),
      pausas: proc.pausas.map(p => ({...p, fim: p.fim ?? fim})),
      usado: entrada.peso,
      obtido: separa ? undefined : saiu,
      separacao,
      perdas: quebra ? Object.fromEntries(tiposPerda.filter(t => n(perdas[t]) > 0).map(t => [t, n(perdas[t])])) : {},
      operador: proc.operador,
      obs: obs.trim(),
      processo: proc.id,
      bags: [
        {
          bag: entrada.bag,
          n: entrada.n,
          i: entrada.i,
          material: entrada.material,
          etapa: entrada.etapa,
          pesoEntrada: entrada.peso,
          pesoSaida: separa ? null : saiu,
          entrada: entrada.entrada,
          saida: fim,
          operador: entrada.operador,
          destino: separa ? 'separado' : proxima ? 'proxima' : 'estoque'
        }
      ]
    };
    if (ultimo) finalizar({id: proc.id, filhos, aps: [ap]});
    else sairBag(proc.id, entrada.bag, ap, filhos);
    notify({
      status: ultimo ? `${title(proc.setor)} finalizada` : 'Bag finalizado · máquina segue rodando',
      title: `Bag ${entrada.n} · lote ${entrada.lote}`,
      detail: separa
        ? `Separado em ${filhos.length} ${filhos.length === 1 ? 'lote' : 'lotes'}: ${filhos.map(f => f.lote).join(', ')}`
        : `${kg(entrada.peso)} → ${kg(saiu)} · ${proxima ? `segue para ${title(proxima)}` : 'vai para o estoque'}`,
      icon: 'check'
    });
    onClose();
  };
  return (
    <>
      <div className="sheet-veil" style={{zIndex: 70}} onClick={onClose} />
      <div className="dialog" role="dialog" aria-modal="true" aria-label="Finalizar bag">
        <p className="label" style={{margin: 0}}>
          {title(proc.setor)} · {ultimo ? 'último bag na máquina' : `${proc.bags.length - 1} ${proc.bags.length - 1 === 1 ? 'bag continua' : 'bags continuam'} rodando`}
        </p>
        <h2 className="wiz-q" style={{margin: '4px 0 0'}}>
          Finalizar bag {entrada.n} · lote {entrada.lote}
        </h2>
        <p className="page-sub">
          Entrou {localTime(entrada.entrada)} com {kg(entrada.peso)} · {title(entrada.material)} · {hours(tempoNaMaquina(entrada.entrada, null, proc.pausas))} na máquina
        </p>
        <div style={{marginTop: 14}}>
          <ChaveSeparou ligada={separa} onChange={setSepara} />
        </div>
        {separa ? (
          <>
            <ItensSeparacao itens={itens} setItens={setItens} proxima={proxima} lote={entrada.lote} />
            {quebra > 0 && <p className="wiz-note">Quebra de {kg(quebra)}.</p>}
          </>
        ) : (
          <>
            <label className="field" style={{maxWidth: 360}}>
              <span>Peso de saída</span>
              <div style={{position: 'relative'}}>
                <input className="input scale-input" inputMode="numeric" value={saida} onChange={e => setSaida(e.target.value)} placeholder="0" autoFocus onKeyDown={e => e.key === 'Enter' && confirmar()} />
                <span className="scale-unit">kg</span>
              </div>
            </label>
            <p className="wiz-note">
              Depois daqui o bag {proxima ? (
                <>
                  segue para <b>{title(proxima)}</b>
                </>
              ) : (
                <>
                  vai para o <b>estoque</b>
                </>
              )}
              .{quebra > 0 ? ` Quebra de ${kg(quebra)}.` : ''}
            </p>
          </>
        )}
        {quebra > 0 && tiposPerda.length > 0 && (
          <div className="fields perdas-campos" style={{marginTop: 8}}>
            {tiposPerda.map(t => (
              <label key={t} className="field">
                <span>{title(t)} (kg)</span>
                <input className="input" inputMode="numeric" value={perdas[t] ?? ''} onChange={e => setPerdas(p => ({...p, [t]: e.target.value}))} placeholder="0" />
              </label>
            ))}
          </div>
        )}
        <label className="field" style={{marginTop: 12}}>
          <span>Observação (opcional)</span>
          <input className="input" value={obs} onChange={e => setObs(e.target.value)} />
        </label>
        <div className="wiz-foot" style={{marginTop: 16}}>
          <Button variant="secondary" size="lg" label="Voltar" onClick={onClose} />
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
            {erro && <span className="wiz-err">{erro}</span>}
            <Button variant="primary" size="lg" icon="check" label={ultimo ? 'Finalizar e fechar o processo' : 'Finalizar este bag'} onClick={confirmar} />
          </div>
        </div>
      </div>
    </>
  );
}

function useAgora(ms = 30000) {
  const [t, setT] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return t;
}

// More bags going into a machine that is already running.
export function AdicionarBags({proc, onClose}) {
  const {adicionarBags, notify, perfil, naArea} = useStore();
  const [deOutroLote, setDeOutroLote] = useState(false);
  const naFila = useBagsNaFila();
  const material = proc.bags[0]?.material ?? null;
  const disponiveis = (naFila.get(proc.setor) ?? []).filter(x => x.material === material);
  const [marcados, marcar] = useMarcados();
  const [operador, setOperador] = useState(perfil.tipo === 'producao' ? perfil.nome.toUpperCase() : proc.operador ?? '');
  const [erro, setErro] = useState(null);
  const escolhidos = disponiveis.filter(x => marcados.has(x.id));
  useEffect(() => {
    const key = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  if (deOutroLote) return <MoverBags proc={proc} onClose={onClose} />;
  const confirmar = () => {
    if (!escolhidos.length) return setErro('Marque os bags que estão entrando.');
    if (!operador.trim()) return setErro('Informe o operador.');
    const quem = operador.trim().toUpperCase();
    adicionarBags(proc.id, escolhidos.map(x => entradaDe(x, quem)));
    notify({
      status: `${escolhidos.length === 1 ? 'Bag adicionado' : 'Bags adicionados'} às ${localTime(agoraISO())}`,
      title: `${title(proc.setor)} · ${escolhidos.map(x => `bag ${x.n}`).join(', ')}`,
      detail: `${kg(escolhidos.reduce((s, x) => s + x.peso, 0))} · ${title(quem)}`,
      icon: 'plus'
    });
    onClose();
  };
  return (
    <>
      <div className="sheet-veil" style={{zIndex: 70}} onClick={onClose} />
      <div className="dialog dialog-largo" role="dialog" aria-modal="true" aria-label="Adicionar bag">
        <h2 className="wiz-q" style={{margin: 0}}>Adicionar bag na {title(proc.setor)}</h2>
        <p className="page-sub">
          A máquina continua rodando. Só aparecem bags de {title(material)} que estão aguardando esta máquina.
        </p>
        {disponiveis.length ? (
          <EscolherBags bags={disponiveis} marcados={marcados} onMarcar={marcar} material={material} />
        ) : (
          <div className="empty">Nenhum outro bag de {title(material)} aguardando {title(proc.setor)}.</div>
        )}
        {pode(perfil, 'moverBag') && naArea(proc.lote) && proc.bags && (
          <div className="adicionar-outro">
            <span>O bag é de outro lote e não está na fila desta máquina?</span>
            <Button size="sm" icon="refresh" label="Trazer bag de outro lote" onClick={() => setDeOutroLote(true)} />
          </div>
        )}
        <div style={{marginTop: 14}}>
          <OperadorCampo valor={operador} onChange={setOperador} />
        </div>
        <div className="wiz-foot" style={{marginTop: 16}}>
          <Button variant="secondary" size="lg" label="Voltar" onClick={onClose} />
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
            {erro && <span className="wiz-err">{erro}</span>}
            <Button variant="primary" size="lg" icon="plus" label={`Adicionar ${escolhidos.length || ''}`.trim()} onClick={confirmar} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------- Finish a process with bags ---------- */

const PASSOS_FIM = ['Saída', 'Perdas', 'Conferir'];

export function FinalizarBags({proc, onClose}) {
  const {loteDe, ativos, finalizar, sairBags, notify, lotes, balances} = useStore();
  const [passo, setPasso] = useState(0);
  const [saidas, setSaidas] = useState({});
  const [separa, setSepara] = useState(false);
  const [itens, setItens] = useState([{...ITEM_VAZIO}]);
  const tiposPerda = ativos('tiposPerda');
  const [perdas, setPerdas] = useState({});
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState(null);
  const agora = Date.now();

  const umLote = new Set(proc.bags.map(e => e.lote)).size === 1;
  // Next stop of each bag after this machine, along its own route.
  const todas = proc.bags.map(e => {
    const lote = loteDe(e.lote);
    const rota = lote ? rotaDoBag(lote, e.i) : [];
    const proxima = rota[e.etapa + 1] ?? null;
    return {...e, lote: e.lote, loteObj: lote, rota, proxima, saida: saidas[e.bag] ?? ''};
  });
  // A bag left blank hasn't come out yet: it keeps running and the process stays open with it.
  const emBranco = x => String(x.saida).trim() === '';
  const ficam = separa ? [] : todas.filter(emBranco);
  const linhas = separa ? todas : todas.filter(x => !emBranco(x));
  const parcial = ficam.length > 0;
  const lotesDoProcesso = [...new Set(linhas.map(e => e.lote))];
  const entrou = linhas.reduce((s, x) => s + x.peso, 0);
  const nosFilhos = itens.reduce((s, it) => s + n(it.peso), 0);
  const saiu = separa ? nosFilhos : linhas.reduce((s, x) => s + n(x.saida), 0);
  // Bags that come out while others stay mix with them inside the machine. A bag that leaves
  // empty passed its material to the ones still running; bags that leave heavier took the excess
  // from them. Only within one lot, so no lot gains or loses another's weight.
  const ficamTotal = ficam.reduce((s, x) => s + x.peso, 0);
  const trocaComQuemFica = parcial && umLote && linhas.length > 0;
  const ajuste = !trocaComQuemFica ? 0 : saiu === 0 ? -entrou : Math.max(0, saiu - entrou);
  const usadoAgora = entrou + ajuste;
  const quebra = Math.max(0, usadoAgora - saiu);
  const somaPerdas = tiposPerda.reduce((s, t) => s + n(perdas[t]), 0);
  const tempo = horasLiquidas(proc, agora);
  const proximaComum = linhas.length && linhas.every(x => x.proxima === linhas[0].proxima) ? linhas[0].proxima : null;
  const avancar = () => {
    if (passo === 0) {
      if (separa) {
        if (itens.some(it => !it.material || !n(it.peso))) return setErro('Complete material e peso de cada separação.');
        if (nosFilhos > entrou) return setErro(`Saiu mais do que entrou (${kg(entrou)}).`);
      } else {
        // Inside the machine the bags mix: one may come out heavier than it went in, and another
        // empty (0 kg) because its material ended up in the others. Only the total has to add up.
        if (!linhas.length) return setErro('Informe o peso de saída de pelo menos um bag.');
        if (!saiu && !trocaComQuemFica) return setErro('Pelo menos um bag precisa sair com peso.');
        if (saiu > entrou && !trocaComQuemFica) return setErro(`${parcial ? 'Os bags que saem pesam' : 'No total saiu'} mais do que entrou (${kg(entrou)}).`);
        if (ajuste > 0 && ajuste >= ficamTotal - ficam.length)
          return setErro(`Os bags que saem pesam ${kg(saiu)}, mais do que tudo que estava na máquina (${kg(entrou + ficamTotal)}).`);
      }
    }
    if (passo === 1 && somaPerdas > quebra) return setErro(`As perdas somam ${kg(somaPerdas)}, mas a quebra foi de ${kg(quebra)}.`);
    setErro(null);
    setPasso(p => (p === 0 && !quebra ? 2 : p + 1));
  };

  const confirmar = () => {
    const fim = agoraISO();
    const base = Date.now();
    const classificadas = Object.fromEntries(tiposPerda.filter(t => n(perdas[t]) > 0).map(t => [t, n(perdas[t])]));
    const filhos = [];
    const usados = new Set(lotes.map(l => l.lote));
    const aps = lotesDoProcesso.map((loteId, k) => {
      const lote = loteDe(loteId);
      const minhas = linhas.filter(x => x.lote === loteId);
      const usado = minhas.reduce((s, x) => s + x.peso, 0) + ajuste;
      const id = `ap-${base}-${k}`;
      const bags = minhas.map(x => ({
        bag: x.bag,
        n: x.n,
        i: x.i,
        material: x.material,
        etapa: x.etapa,
        pesoEntrada: x.peso,
        pesoSaida: separa ? null : n(x.saida),
        entrada: x.entrada,
        saida: fim,
        operador: x.operador,
        destino: separa ? 'separado' : !n(x.saida) ? 'juntado' : x.proxima ? 'proxima' : 'estoque'
      }));
      // Bags of different lots mix in the machine, so one lot's bags may come out with another's
      // material. Each lot is credited with the process yield on what it put in.
      const obtido = separa ? null : umLote ? bags.reduce((s, x) => s + x.pesoSaida, 0) : Math.round(usado * (saiu / entrou));
      let separacao;
      if (separa) {
        const feito = lotesFilhos({itens, lote, proc, restante: minhas[0].rota.slice(minhas[0].etapa + 1), usados, apontamento: id});
        filhos.push(...feito.filhos);
        separacao = feito.separacao;
      }
      const saiuLote = separa ? nosFilhos : obtido;
      // Classified losses are shared among the lots in proportion to what each one lost.
      const parte = quebra ? Math.max(0, usado - saiuLote) / quebra : 0;
      return {
        id,
        lote: loteId,
        etapa: Math.max(0, (balances.get(loteId)?.rota ?? []).indexOf(proc.setor)),
        setor: proc.setor,
        data: localDate(proc.inicio),
        inicio: localTime(proc.inicio),
        fim: localTime(fim),
        horas: tempo,
        pausas: proc.pausas.map(p => ({...p, fim: p.fim ?? fim})),
        usado,
        obtido: separa ? undefined : obtido,
        separacao,
        perdas: Object.fromEntries(Object.entries(classificadas).map(([t, v]) => [t, Math.round(v * parte)]).filter(([, v]) => v > 0)),
        operador: proc.operador,
        obs: obs.trim(),
        processo: proc.id,
        bags
      };
    });
    // What moved between the bags leaving and the ones staying, spread by their weight.
    const ajustes = {};
    if (ajuste) {
      let resto = -ajuste;
      ficam.forEach((x, k) => {
        const parte = k === ficam.length - 1 ? resto : Math.round((-ajuste * x.peso) / ficamTotal);
        ajustes[x.bag] = x.peso + parte;
        resto -= parte;
      });
    }
    if (parcial) sairBags(proc.id, linhas.map(x => x.bag), aps, filhos, ajustes);
    else finalizar({id: proc.id, filhos, aps});
    notify({
      status: parcial
        ? `${linhas.length} ${linhas.length === 1 ? 'bag finalizado' : 'bags finalizados'} · ${ficam.length} ${ficam.length === 1 ? 'continua' : 'continuam'} em ${title(proc.setor)}`
        : `${title(proc.setor)} finalizada · rendimento ${pct(saiu / entrou).replace('+', '')}`,
      title: `${linhas.length} ${linhas.length === 1 ? 'bag' : 'bags'} · ${lotesDoProcesso.map(l => `lote ${l}`).join(', ')}`,
      detail: filhos.length
        ? `Separado em ${filhos.length} ${filhos.length === 1 ? 'lote' : 'lotes'}: ${filhos.map(f => f.lote).join(', ')}`
        : proximaComum
          ? `${kg(saiu)} seguem para ${title(proximaComum)}`
          : linhas.every(x => !x.proxima)
            ? `${kg(saiu)} foram para o estoque`
            : `${kg(saiu)} seguem cada bag para a sua próxima máquina`,
      icon: 'check'
    });
    onClose();
  };

  return (
    <motion.section className="panel wiz finishing" initial={{opacity: 0, y: 10}} animate={{opacity: 1, y: 0}} transition={{duration: 0.3, ease: EASE_OUT}}>
      <div className="wiz-head">
        <div>
          <h2 className="section-title">
            Finalizar · {title(proc.setor)} · {proc.bags.length} {proc.bags.length === 1 ? 'bag' : 'bags'}
          </h2>
          <p className="page-sub" style={{fontSize: 14}}>
            {[...new Set(todas.map(x => x.lote))].map(l => `Lote ${l}`).join(', ')} · entraram {kg(todas.reduce((t, x) => t + x.peso, 0))} · desde {localTime(proc.inicio)} · {title(proc.operador)}
          </p>
        </div>
        <Passos passos={quebra ? PASSOS_FIM : PASSOS_FIM.filter(p => p !== 'Perdas')} atual={!quebra && passo === 2 ? 1 : passo} />
      </div>

      {passo === 0 && (
        <Corpo passo={0}>
          <p className="wiz-q">{separa ? 'Em quais materiais a máquina separou?' : 'Quanto pesou cada bag na saída?'}</p>
          {umLote && <ChaveSeparou ligada={separa} onChange={setSepara} />}
          {separa ? (
            <ItensSeparacao itens={itens} setItens={setItens} proxima={todas[0].proxima} lote={todas[0].lote} />
          ) : (
            <div className="saida-bags">
              <div className="saida-bag saida-topo">
                <span>Bag</span>
                <span className="num">Entrou</span>
                <span className="num">Saiu</span>
                <span>Vai para</span>
              </div>
              {todas.map((x, k) => (
                <div key={x.bag} className={`saida-bag ${emBranco(x) ? 'fica' : ''}`}>
                  <span>
                    <b>Bag {x.n}</b> · lote {x.lote}
                    <small> · {title(x.material)}</small>
                  </span>
                  <span className="num">{kg(x.peso)}</span>
                  <span className="saida-peso">
                    <input
                      className="input"
                      inputMode="numeric"
                      value={x.saida}
                      autoFocus={k === 0}
                      onChange={e => setSaidas(s => ({...s, [x.bag]: e.target.value}))}
                      onKeyDown={e => {
                        if (e.key !== 'Enter') return;
                        const prox = e.currentTarget.closest('.saida-bag').nextElementSibling?.querySelector('input');
                        if (prox) prox.focus();
                        else e.currentTarget.blur();
                      }}
                      placeholder="—"
                      aria-label={`Peso de saída do bag ${x.n}`}
                    />
                    <span className="scale-unit">kg</span>
                  </span>
                  <span className="saida-destino">{emBranco(x) ? 'Continua na máquina' : !n(x.saida) ? 'Vazio · juntado' : x.proxima ? title(x.proxima) : 'Estoque'}</span>
                </div>
              ))}
              <div className="saida-bag saida-total">
                <span>{parcial && linhas.length ? `Saindo agora · ${linhas.length} ${linhas.length === 1 ? 'bag' : 'bags'}` : 'Total'}</span>
                <span className="num">{kg(parcial && linhas.length ? entrou : todas.reduce((s, x) => s + x.peso, 0))}</span>
                <span className="num">{kg(saiu)}</span>
                <span>{quebra ? `quebra ${kg(quebra)}` : ''}</span>
              </div>
            </div>
          )}
          {parcial && linhas.length > 0 && (
            <p className="wiz-note">
              {ficam.length} {ficam.length === 1 ? 'bag continua' : 'bags continuam'} rodando em {title(proc.setor)} ({kg(ficamTotal + -ajuste)}). O processo segue aberto com {ficam.length === 1 ? 'ele' : 'eles'}.
              {ajuste < 0 && ` O material do bag vazio (${kg(-ajuste)}) ficou nos bags que continuam.`}
              {ajuste > 0 && ` Os bags que saem levaram ${kg(ajuste)} dos que continuam.`}
            </p>
          )}
          {(saiu > 0 || ajuste < 0) && !quebra && (
            <p className="wiz-note sem-perda">
              <Icon name="check" size={15} stroke={2.6} /> Todo o material foi destinado. Não há perdas para informar.
            </p>
          )}
        </Corpo>
      )}

      {passo === 1 && (
        <Corpo passo={1}>
          <p className="wiz-q">Do que se perdeu ({kg(quebra)}), quanto foi:</p>
          <div className="fields perdas-campos">
            {tiposPerda.map(t => (
              <label key={t} className="field">
                <span>{title(t)} (kg)</span>
                <input className="input big-input" inputMode="numeric" value={perdas[t] ?? ''} onChange={e => setPerdas(p => ({...p, [t]: e.target.value}))} placeholder="0" />
              </label>
            ))}
          </div>
          {!tiposPerda.length && <p className="wiz-note">Nenhum tipo de perda cadastrado. A perda fica sem categoria; peça ao gerente para cadastrar os tipos.</p>}
          <p className="wiz-note">
            Classificado: {kg(somaPerdas)} de {kg(quebra)}
            {quebra > somaPerdas ? ` · ${kg(quebra - somaPerdas)} ficam sem categoria` : ''}
          </p>
        </Corpo>
      )}

      {passo === 2 && (
        <Corpo passo={2}>
          <p className="wiz-q">Confira antes de finalizar</p>
          <div className="review">
            <div>
              <span>Entrou</span>
              <b>{kg(entrou)}</b>
              <small>
                {linhas.length} {linhas.length === 1 ? 'bag' : 'bags'}
                {parcial ? ` · ${ficam.length} ${ficam.length === 1 ? 'continua' : 'continuam'} na máquina` : ''}
                {ajuste > 0 ? ` · levaram ${kg(ajuste)} dos que ficam` : ajuste < 0 ? ` · o material ficou nos que continuam` : ''}
              </small>
            </div>
            <div>
              <span>{separa ? 'Lotes filhos' : 'Saiu'}</span>
              <b>{kg(saiu)}</b>
              <small>{separa ? `${itens.length} ${itens.length === 1 ? 'material' : 'materiais'}` : proximaComum ? `→ ${title(proximaComum)}` : linhas.every(x => !x.proxima) ? '→ estoque' : 'cada bag segue sua rota'}</small>
            </div>
            <div>
              <span>Quebra</span>
              <b style={quebra ? {color: 'var(--stop)'} : null}>{kg(quebra)}</b>
              <small>{pct(quebra / entrou).replace('+', '')}</small>
            </div>
            <div>
              <span>Tempo trabalhado</span>
              <b>{hours(tempo)}</b>
              <small>
                {localTime(proc.inicio)} até agora
                {proc.pausas.length ? ` · ${proc.pausas.length} ${proc.pausas.length === 1 ? 'parada' : 'paradas'}` : ''}
              </small>
            </div>
          </div>
          {!separa && (
            <div className="bags-lista-curta">
              {linhas.map(x => (
                <span key={x.bag}>
                  Bag {x.n} · {kg(x.peso)} → {n(x.saida) ? kg(n(x.saida)) : 'vazio, juntado aos outros'} · {hours(tempoNaMaquina(x.entrada, null, proc.pausas, agora))} na máquina
                </span>
              ))}
            </div>
          )}
          <label className="field" style={{marginTop: 16}}>
            <span>Observação (opcional)</span>
            <input className="input" value={obs} onChange={e => setObs(e.target.value)} placeholder="Algo diferente neste processo?" />
          </label>
        </Corpo>
      )}

      <Rodape
        passo={passo}
        erro={erro}
        onVoltar={() => {
          setErro(null);
          setPasso(p => (p === 2 && !quebra ? 0 : p - 1));
        }}
        onAvancar={passo === 2 ? confirmar : avancar}
        avancarLabel={passo === 2 ? (parcial ? `Finalizar ${linhas.length} ${linhas.length === 1 ? 'bag' : 'bags'}` : 'Confirmar e finalizar') : 'Avançar'}
        final={passo === 2}
      />
      <div style={{textAlign: 'right', marginTop: 8}}>
        <Button variant="ghost" size="sm" label="Fechar sem finalizar" onClick={onClose} />
      </div>
    </motion.section>
  );
}
