import { useEffect, useMemo, useState } from 'react'
import { Shell } from '../components/Shell'
import { Ajuda } from '../components/Ajuda'
import { GraficoCusto } from '../components/GraficoCusto'
import { carregarDashboard, getUsuario, resumirPeriodo } from '../services/api'
import { rotuloStatus } from '../services/formatos'

const brl = (v) => 'R$ ' + v.toFixed(2).replace('.', ',')
const pct = (v) => v.toFixed(1).replace('.', ',') + '%'

const traco = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }

// texto abaixo do gráfico: compara a primeira e a última ração do gráfico
function resumoEvolucao(evolucao) {
  const v = evolucao.filter((p) => p.valor !== null).map((p) => p.valor)
  if (v.length < 2) return ''
  const var_ = ((v[v.length - 1] - v[0]) / v[0]) * 100
  if (Math.abs(var_) < 0.05) return 'O custo se manteve estável.'
  return `${var_ < 0 ? 'O custo caiu' : 'O custo subiu'} ${pct(Math.abs(var_))} da primeira para a última ração.`
}

const DIA = 24 * 3600 * 1000
const dataIso = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const opcoesPeriodo = [
  { id: '7', rotulo: '7 dias' },
  { id: '30', rotulo: '30 dias' },
  { id: 'custom', rotulo: 'Personalizado' },
]

export function Dashboard({ aoSair, aoNavegar, aoAbrir }) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')
  const [periodo, setPeriodo] = useState('30')
  const [de, setDe] = useState(() => dataIso(Date.now() - 30 * DIA))
  const [ate, setAte] = useState(() => dataIso(Date.now()))
  const usuario = getUsuario()

  useEffect(() => {
    carregarDashboard().then(setDados).catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível carregar os dados.'))
  }, [])

  // intervalo escolhido em ms; "personalizado" vai do começo do dia inicial ao fim do dia final
  const intervalo = (() => {
    if (periodo !== 'custom') return { de: Date.now() - Number(periodo) * DIA, ate: Date.now() + DIA, erro: '' }
    if (!de || !ate) return { erro: 'Escolha as duas datas.' }
    const ini = new Date(`${de}T00:00:00`).getTime()
    const fim = new Date(`${ate}T23:59:59.999`).getTime()
    if (Number.isNaN(ini) || Number.isNaN(fim)) return { erro: 'Data inválida.' }
    if (ini > fim) return { erro: 'A data inicial não pode ser depois da final.' }
    return { de: ini, ate: fim, erro: '' }
  })()
  const resumo = useMemo(
    () => (dados && !intervalo.erro ? resumirPeriodo(dados, intervalo.de, intervalo.ate) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados, periodo, de, ate],
  )
  const nomePeriodo = periodo === 'custom' ? 'no período escolhido' : `nos últimos ${periodo} dias`

  const v = resumo?.variacaoCusto
  const notaCusto = v == null
    ? 'Média do período'
    : `${v < 0 ? '↓ -' : '↑ +'}${brl(Math.abs(v))} vs. período anterior`

  return (
    <Shell
      ativo="dashboard"
      aoSair={aoSair}
      aoNavegar={aoNavegar}
    >
      <div className="dash-cabecalho">
        <div>
          <h1>Dashboard <span className="ponto">•</span> Visão Inicial</h1>
          <p className="sub">Olá, <b>{usuario?.nome.split(' ')[0] ?? ''}</b> • Aqui está o resumo das suas rações</p>
        </div>
        <div className="cab-acoes">
          <div className="periodo-dash" role="group" aria-label="Período mostrado no resumo">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden {...traco}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            {opcoesPeriodo.map((o) => (
              <button key={o.id} type="button" className={`periodo-opcao ${periodo === o.id ? 'ativo' : ''}`} aria-pressed={periodo === o.id} onClick={() => setPeriodo(o.id)}>{o.rotulo}</button>
            ))}
          </div>
          <button className="btn-topo" data-guia="btn-nova" onClick={() => aoNavegar('nova')}>
            <span className="mais">+</span> Nova Otimização
          </button>
        </div>
      </div>

      {periodo === 'custom' && (
        <div className="periodo-datas">
          <label>De <input type="date" className="texto" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} /></label>
          <label>Até <input type="date" className="texto" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} /></label>
          {intervalo.erro && <span className="campo-erro" role="alert">{intervalo.erro}</span>}
        </div>
      )}

      {erro && <div className="erro">{erro}</div>}

      <Ajuda passos={[
        'Esta é a tela inicial: um resumo das rações que você já calculou.',
        'No alto, escolha o período do resumo: 7 dias, 30 dias ou personalizado, com as datas que você quiser.',
        'Os três quadros mostram quantas rações você calculou, quanto você economizou e o custo médio do kg.',
        'O gráfico mostra como o custo da ração mudou nos últimos meses.',
        'A tabela lista as últimas rações. Toque em uma linha para ver a receita.',
        'Para calcular uma ração nova, toque em "Nova Otimização".',
      ]} />

      <section className="cards" data-guia="dash-resumo">
        <div className="kpi">
          <svg width="44" height="44" viewBox="0 0 24 24" {...traco}><rect x="3" y="13" width="4" height="8" rx="1" /><rect x="10" y="8" width="4" height="13" rx="1" /><rect x="17" y="3" width="4" height="18" rx="1" /></svg>
          <p className="kpi-titulo">Rações calculadas</p>
          <p className="kpi-valor">{resumo?.totalFormulacoes ?? '–'}</p>
          <p className="kpi-nota">{nomePeriodo}</p>
        </div>
        <div className="kpi">
          <svg width="44" height="44" viewBox="0 0 24 24" {...traco}><circle cx="12" cy="12" r="9.5" /><path d="M15 9.5c-.5-1-1.600-1.500-3-1.500-1.700 0-3 .8-3 2s1.300 1.700 3 2 3 .8 3 2-1.300 2-3 2c-1.400 0-2.500-.5-3-1.500M12 6v2M12 16v2" /></svg>
          <p className="kpi-titulo">Quanto você economizou</p>
          <p className="kpi-valor">{resumo?.economiaMedia != null ? pct(resumo.economiaMedia) : '–'}</p>
          <p className="kpi-nota">vs. formulação anterior</p>
        </div>
        <div className="kpi">
          <svg width="44" height="44" viewBox="0 0 24 24" {...traco}><path d="M12 3v18M7 21h10M4 7h16" /><path d="M4 7l-2.500 7a3.500 3.500 0 0 0 5 0L4 7ZM20 7l-2.500 7a3.500 3.500 0 0 0 5 0L20 7Z" /></svg>
          <p className="kpi-titulo">Custo médio do kg</p>
          <p className="kpi-valor">{resumo?.custoMedioKg != null ? brl(resumo.custoMedioKg) : '–'}</p>
          <p className="kpi-nota">{notaCusto}</p>
        </div>
      </section>

      <div className="dash-baixo">
        <section className="card-branco" data-guia="dash-grafico">
          <h2>Como o custo mudou</h2>
          <p className="sub-grafico">Cada ponto é uma ração com resultado ótimo (reais por kg). Quanto mais baixo, mais barata.</p>
          {resumo ? <GraficoCusto pontos={resumo.evolucao} /> : <div className="vazio">{intervalo.erro || 'Carregando…'}</div>}
          {resumo && <p className="nota-grafico">{resumoEvolucao(resumo.evolucao)}</p>}
        </section>

        <section className="card-branco" data-guia="dash-tabela">
          <h2>Rações do período</h2>
          <div className="tabela-wrap">
            <table>
              <thead>
                <tr><th>Data</th><th>Nº</th><th>Nome da ração</th><th>Custo por kg</th><th>Economia</th><th>Situação</th></tr>
              </thead>
              <tbody>
                {resumo?.historico.map((f) => (
                  <tr key={f.id} className="linha-clicavel" onClick={() => aoAbrir(f.id)} title="Ver resultado">
                    <td>{f.data}</td>
                    <td>{f.codigo}</td>
                    <td>{f.formula}</td>
                    <td>{f.custoKg != null ? brl(f.custoKg) : '–'}</td>
                    <td>{f.economia != null ? pct(f.economia) : '–'}</td>
                    <td>
                      <span className={`status ${(rotuloStatus[f.status] ?? rotuloStatus['Em análise']).classe}`}>{(rotuloStatus[f.status] ?? rotuloStatus['Em análise']).texto}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {resumo && resumo.historico.length === 0 && <div className="vazio">{dados?.historico.length ? 'Nenhuma ração calculada neste período. Escolha outro período.' : 'Você ainda não calculou nenhuma ração. Toque em “Nova Otimização” para começar.'}</div>}
            {!resumo && !erro && <div className="vazio">{intervalo.erro || 'Carregando…'}</div>}
          </div>
          <button className="link-tabela" onClick={() => aoNavegar('historico')}>Ver histórico de otimizações →</button>
        </section>
      </div>

      <button className="btn-nova so-mobile" data-guia="btn-nova" onClick={() => aoNavegar('nova')}>
        <span style={{ fontSize: 38, lineHeight: 1, fontWeight: 300 }}>+</span> Nova Otimização
      </button>
      <p className="rodape">Fatec • Projeto de Extensão - v1.0</p>
    </Shell>
  )
}
