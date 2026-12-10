import {useEffect, useRef, useState} from 'react';
import {useStore} from '../state/store.jsx';
import {kg, nomeVolume, pct, title, today} from '../state/data.js';
import {pode} from '../state/perfis.js';
import {materiaisConfigurados, sugerirRota} from '../state/rotas.js';
import {Button} from './Button.jsx';
import {parseKg} from './Dialog.jsx';
import {Icon} from './Icon.jsx';

// A caçamba arrives loose and is weighed whole. Until someone bags it, no machine sees it; bagging it
// says how many bags came out, the material and weight of each one, and so the route of each bag.

export function CacambasAguardando({titulo = 'Caçambas aguardando ensacar'}) {
  const {lotes, balances, perfil} = useStore();
  const [aberta, setAberta] = useState(null);
  if (!pode(perfil, 'ensacar')) return null;
  const lista = lotes.filter(l => l.aguardandoEnsaque && (balances.get(l.lote)?.cacamba ?? 0) > 0).sort((a, b) => a.data.localeCompare(b.data));
  if (!lista.length) return null;
  return (
    <section className="cacambas">
      <div className="cacambas-topo">
        <h3>
          <Icon name="bag" size={16} /> {titulo} <span className="seg-n">{lista.length}</span>
        </h3>
        <small>Só entram em máquina depois de separadas em bags.</small>
      </div>
      <div className="cacambas-lista">
        {lista.map(l => {
          const b = balances.get(l.lote);
          return (
            <div key={l.lote} className="cacamba">
              <div>
                <b className="mono">Lote {l.lote}</b>
                <span>
                  {title(l.cliente)} · {l.bags.length} {nomeVolume(l.embalagem, l.bags.length).toLowerCase()} · {kg(b.cacamba)}
                  {l.materiais?.length ? ` · ${l.materiais.map(title).join(', ')}` : ''}
                </span>
              </div>
              <Button variant="primary" size="sm" icon="bag" label="Ensacar" onClick={() => setAberta(l.lote)} />
            </div>
          );
        })}
      </div>
      {aberta && <EnsacarCacamba lote={aberta} onClose={() => setAberta(null)} />}
    </section>
  );
}

export function EnsacarCacamba({lote: id, onClose}) {
  const {loteDe, cadastros, ativos, ensacar, notify, perfil} = useStore();
  const lote = loteDe(id);
  const rotas = cadastros.rotas.filter(r => r.ativo);
  // Logistics picks among the materials the PCP linked to a route, like at receiving.
  const opcoes = pode(perfil, 'editarRota') ? ativos('materiais') : materiaisConfigurados(cadastros);
  const inicial = lote?.materiais?.length === 1 ? lote.materiais[0] : '';
  const [todos, setTodos] = useState(inicial);
  const [linhas, setLinhas] = useState([{material: inicial, peso: ''}]);
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState(null);
  const campos = useRef([]);
  useEffect(() => {
    const key = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  if (!lote) return null;

  const original = lote.bags.reduce((s, b) => s + b, 0);
  const pesos = linhas.map(l => parseKg(l.peso) ?? 0);
  const total = pesos.reduce((s, p) => s + p, 0);
  const diferenca = total - original;
  const rotaDe = m => sugerirRota(m, rotas)?.etapas ?? [];
  const semRota = [...new Set(linhas.map(l => l.material).filter(m => m && !rotaDe(m).length))];

  const mudarQuantidade = texto => {
    const n = Math.min(200, Math.max(1, Number(texto.replace(/\D/g, '')) || 1));
    setLinhas(l => (n <= l.length ? l.slice(0, n) : [...l, ...Array.from({length: n - l.length}, () => ({material: todos, peso: ''}))]));
  };
  const muda = (i, campo, valor) => setLinhas(l => l.map((x, j) => (j === i ? {...x, [campo]: valor} : x)));
  const adicionar = () => {
    setLinhas(l => [...l, {material: todos, peso: ''}]);
    setTimeout(() => campos.current[linhas.length]?.focus(), 0);
  };
  const remover = i => setLinhas(l => (l.length > 1 ? l.filter((_, j) => j !== i) : l));
  const proximo = i => {
    const alvo = campos.current[i + 1];
    if (alvo) {
      alvo.focus();
      alvo.select();
    } else campos.current[i]?.blur();
  };

  const confirmar = () => {
    const faltaMaterial = linhas.map((l, i) => (l.material ? null : i + 1)).filter(Boolean);
    const faltaPeso = pesos.map((p, i) => (p ? null : i + 1)).filter(Boolean);
    if (faltaMaterial.length) return setErro(`Escolha o material ${faltaMaterial.length === 1 ? 'do bag' : 'dos bags'} ${faltaMaterial.join(', ')}.`);
    if (faltaPeso.length) return setErro(`Informe o peso ${faltaPeso.length === 1 ? 'do bag' : 'dos bags'} ${faltaPeso.join(', ')}.`);
    // The heaviest material sets the lot's route; bags of other materials keep their own.
    const porMaterial = new Map();
    linhas.forEach((l, i) => porMaterial.set(l.material, (porMaterial.get(l.material) ?? 0) + pesos[i]));
    const principal = [...porMaterial.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const rotaLote = lote.rota?.length ? lote.rota : rotaDe(principal);
    const rotasBags = linhas.map(l => {
      const r = rotaDe(l.material);
      return r.length && JSON.stringify(r) !== JSON.stringify(rotaLote) ? r : null;
    });
    ensacar({
      id: `ens-${Date.now()}`,
      lote: id,
      data: today(),
      bags: pesos,
      materiais: linhas.map(l => l.material),
      rota: rotaLote,
      rotas: rotasBags.some(Boolean) ? rotasBags : null,
      pesoOriginal: original,
      responsavel: perfil.nome.toUpperCase(),
      obs: obs.trim() || null
    });
    notify({
      status: 'Caçamba ensacada',
      title: `Lote ${id} · ${linhas.length} ${linhas.length === 1 ? 'bag' : 'bags'} · ${kg(total)}`,
      detail: rotaLote.length ? `Aguardando ${title(rotaLote[0])}` : 'Aguardando rota do PCP',
      icon: 'bag'
    });
    onClose();
  };

  return (
    <>
      <div className="sheet-veil" style={{zIndex: 70}} onClick={onClose} />
      <div className="dialog dialog-largo" role="dialog" aria-modal="true" aria-label="Ensacar caçamba">
        <p className="label" style={{margin: 0}}>
          {title(lote.cliente)} · recebido {lote.data.split('-').reverse().join('/')}
        </p>
        <h2 className="wiz-q" style={{margin: '4px 0 0'}}>
          Ensacar o lote {id}
        </h2>
        <p className="page-sub">
          Chegou {lote.bags.length === 1 ? 'uma caçamba' : `${lote.bags.length} caçambas`} com {kg(original)}. Informe os bags que saíram, o material e o peso de cada um. O lote continua com o mesmo número.
        </p>

        <div className="split-todos" style={{marginTop: 14}}>
          <label className="field">
            <span>Quantidade de bags</span>
            <input className="input" inputMode="numeric" value={linhas.length} onChange={e => mudarQuantidade(e.target.value)} onFocus={e => e.target.select()} />
          </label>
          <label className="field" style={{gridColumn: 'span 2'}}>
            <span>Material de todos</span>
            <select
              className="input"
              value={todos}
              onChange={e => {
                setTodos(e.target.value);
                setLinhas(l => l.map(x => ({...x, material: e.target.value})));
              }}
            >
              <option value="">{opcoes.length ? 'Selecione' : 'Nenhum material com rota'}</option>
              {opcoes.map(m => (
                <option key={m} value={m}>
                  {title(m)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="ensaque-linhas">
          {linhas.map((l, i) => (
            <div key={i} className="ensaque-linha">
              <span className="ensaque-n">Bag {i + 1}</span>
              <select className="input" value={l.material} onChange={e => muda(i, 'material', e.target.value)} aria-label={`Material do bag ${i + 1}`}>
                <option value="">Material</option>
                {opcoes.map(m => (
                  <option key={m} value={m}>
                    {title(m)}
                  </option>
                ))}
              </select>
              <span className="ensaque-peso">
                <input
                  ref={el => (campos.current[i] = el)}
                  className="input"
                  inputMode="numeric"
                  value={l.peso}
                  placeholder="0"
                  aria-label={`Peso do bag ${i + 1}`}
                  onChange={e => muda(i, 'peso', e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), proximo(i))}
                />
                <span className="scale-unit">kg</span>
              </span>
              <button type="button" className="ensaque-tirar" aria-label={`Remover o bag ${i + 1}`} title="Remover este bag" disabled={linhas.length === 1} onClick={() => remover(i)}>
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>
        <div style={{marginTop: 8}}>
          <Button size="sm" icon="plus" label="Adicionar bag" onClick={adicionar} />
        </div>

        <div className="ensaque-total">
          <div>
            <span>Caçamba</span>
            <b>{kg(original)}</b>
          </div>
          <div>
            <span>Bags</span>
            <b>{kg(total)}</b>
          </div>
          <div className={total && Math.abs(diferenca) > original * 0.02 ? 'alerta' : ''}>
            <span>Diferença</span>
            <b>
              {total ? `${diferenca > 0 ? '+' : ''}${kg(diferenca)}` : '—'}
              {total && original ? ` (${pct(diferenca / original)})` : ''}
            </b>
          </div>
        </div>
        {semRota.length > 0 && (
          <p className="wiz-note" style={{color: 'var(--ready)'}}>
            <Icon name="alert" size={13} /> {semRota.map(title).join(', ')} não {semRota.length === 1 ? 'está ligado' : 'estão ligados'} a uma rota: {semRota.length === 1 ? 'esse bag fica' : 'esses bags ficam'} aguardando o PCP.
          </p>
        )}
        <label className="field" style={{marginTop: 10}}>
          <span>Observação (opcional)</span>
          <input className="input" value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex.: parte molhada, impureza…" />
        </label>
        <div className="wiz-foot" style={{marginTop: 16}}>
          <Button variant="secondary" size="lg" label="Voltar" onClick={onClose} />
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
            {erro && <span className="wiz-err">{erro}</span>}
            <Button variant="primary" size="lg" icon="check" label={`Ensacar ${linhas.length} ${linhas.length === 1 ? 'bag' : 'bags'}`} onClick={confirmar} />
          </div>
        </div>
      </div>
    </>
  );
}
