import { useEffect, useState } from 'react';
import { Shell } from '../components/Shell';
import { useAvisos } from '../components/Avisos';
import { Ajuda } from '../components/Ajuda';
import { buscarModelo, buscarProblema, getUsuario, listarResultados } from '../services/api';
import { falar, parar, pesoFalado, reaisFalado, vozSuportada } from '../services/voz';
const num = (v, casas = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const brl = (v) => 'R$ ' + num(v);

// "Proteína mínima" / "Proteína máxima" -> { base: 'Proteína', tipo: 'min' | 'max' }
const separarLimite = (nome) => {
    const m = nome.match(/^(.*) (m[ií]nim[oa]|m[aá]xim[oa])$/i);
    if (!m)
        return null;
    return { base: m[1], tipo: m[2].toLowerCase().startsWith('m') && /^m[ií]n/i.test(m[2]) ? 'min' : 'max' };
};

const perto = (x, y) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));
// O solver costuma parar exatamente no limite (a ração mais barata exige o mínimo possível), então isso é "ok", mas vale avisar.
function situacao(n) {
    if (!n.ok)
        return { classe: 'fora', texto: '✗ Fora da faixa' };
    if (n.min != null && perto(n.obtido, n.min))
        return { classe: 'limite', texto: '✓ No limite mínimo' };
    if (n.max != null && perto(n.obtido, n.max))
        return { classe: 'limite', texto: '✓ No limite máximo' };
    return { classe: 'ok', texto: '✓ Dentro da faixa' };
}

const fracao = (v) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' %';
const faixaTexto = (min, max) => (min != null && max != null ? `${num(min)} a ${num(max)}` : min != null ? `mínimo ${num(min)}` : `máximo ${num(max)}`);

// O que a formulação usou, para explicar um resultado inviável: os ingredientes (preço e limite) e as exigências.
// Como as frações somam 1, a ração nunca passa do maior teor entre os ingredientes nem fica abaixo do menor:
// se a exigência pede mais (ou menos) que isso, ela sozinha já torna o problema impossível.
function resumirUso(modelo) {
    const restricoes = modelo.restricoes ?? [];
    const ingredientes = modelo.variaveis.map((v) => {
        const limites = restricoes.filter((r) => r.unidade === 'fração' && Object.keys(r.coeficientes ?? {}).length === 1 && r.coeficientes[v.nome] != null);
        const partes = limites.map((r) => (r.sinal === '=' ? `fixo em ${fracao(r.valor)}` : r.sinal === '>=' ? `mínimo ${fracao(r.valor)}` : `máximo ${fracao(r.valor)}`));
        return { nome: v.nome, preco: v.coeficiente_objetivo, limite: partes.join(' · ') || '—' };
    });
    const mapa = new Map();
    for (const r of restricoes) {
        if (r.unidade === 'fração')
            continue;
        const sep = separarLimite(r.nome);
        if (!sep)
            continue;
        const item = mapa.get(sep.base) ?? { base: sep.base, unidade: r.unidade ?? '', min: null, max: null, teores: modelo.variaveis.map((v) => r.coeficientes?.[v.nome] ?? 0) };
        item[sep.tipo] = r.valor;
        mapa.set(sep.base, item);
    }
    const exigencias = [...mapa.values()].map((n) => {
        const maior = Math.max(...n.teores);
        const menor = Math.min(...n.teores);
        const motivo = n.min != null && n.min > maior + 1e-9
            ? `Nenhum ingrediente chega a ${num(n.min)}: o maior teor é ${num(maior)}.`
            : n.max != null && n.max < menor - 1e-9
                ? `Todos os ingredientes têm pelo menos ${num(menor)}, acima do máximo de ${num(n.max)}.`
                : '';
        return { ...n, maior, motivo };
    });
    return { ingredientes, exigencias };
}

export function Resultado({ id, aoNavegar, aoSair }) {
    const avisos = useAvisos();
    const aoVoltar = () => aoNavegar('dashboard');
    const aoNova = () => aoNavegar('nova');
    const [problema, setProblema] = useState(null);
    const [res, setRes] = useState(undefined);
    const [modelo, setModelo] = useState(null);
    const [erro, setErro] = useState('');
    const [quantidade, setQuantidade] = useState('100');
    useEffect(() => {
        Promise.all([buscarProblema(id), listarResultados(id), buscarModelo(id)])
            .then(([p, r, m]) => { setProblema(p); setRes(r[0] ?? null); setModelo(m); })
            .catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível carregar o resultado.'));
    }, [id]);
    const kg = Math.max(0, Number(quantidade.replace(',', '.')) || 0);
    const preco = new Map(modelo?.variaveis.map((v) => [v.nome, v.coeficiente_objetivo]));
    const unidade = new Map(modelo?.restricoes.map((r) => [r.nome, r.unidade]));
    const itens = (res?.variaveis ?? []).filter((v) => v.valor > 1e-6).sort((a, b) => b.valor - a.valor);
    const otimo = res?.status === 'OTIMO' && res.valor_objetivo != null;
    const uso = res && !otimo && modelo ? resumirUso(modelo) : null;
    const impossiveis = uso ? uso.exigencias.filter((e) => e.motivo) : [];
    // abaixo de 1 kg mostra em gramas (0,07 kg -> 70 g), mais fácil de pesar e de entender
    const qtd = (v) => (v < 1 ? { n: num(v * 1000, v * 1000 < 10 ? 1 : 0), u: 'g' } : { n: num(v), u: 'kg' });

    // Junta "X mínimo" e "X máximo" em uma única faixa por nutriente (as de fração, por ingrediente, ficam de fora).
    const nutrientes = (() => {
        const mapa = new Map();
        for (const r of res?.restricoes ?? []) {
            if (unidade.get(r.nome) === 'fração')
                continue;
            const sep = separarLimite(r.nome);
            if (!sep)
                continue;
            const item = mapa.get(sep.base) ?? { base: sep.base, unidade: unidade.get(r.nome) ?? '', min: null, max: null, obtido: r.valor_calculado, ok: true };
            item[sep.tipo] = r.valor_restricao;
            // resultados gravados antes da correção podem vir marcados como não atendidos por erro de arredondamento
            // (3259,99998 contra 3260); por isso a tela também confere com tolerância proporcional ao valor
            const tol = 1e-6 * Math.max(1, Math.abs(r.valor_restricao));
            const dentro = r.sinal === '>=' ? r.valor_calculado >= r.valor_restricao - tol : r.sinal === '<=' ? r.valor_calculado <= r.valor_restricao + tol : Math.abs(r.valor_calculado - r.valor_restricao) <= tol;
            item.ok = item.ok && Boolean(r.atendida || dentro);
            mapa.set(sep.base, item);
        }
        return [...mapa.values()];
    })();

    // "Por que essa receita?": explica o resultado com os próprios números dele (nada fixo para um exemplo).
    const porque = (() => {
        if (!otimo || !modelo || itens.length === 0)
            return null;
        const maior = itens[0];
        const precosUsados = itens.map((i) => preco.get(i.nome) ?? 0).sort((a, b) => a - b);
        const posicao = precosUsados.indexOf(preco.get(maior.nome) ?? 0) + 1;
        const noMinimo = nutrientes.filter((n) => n.min != null && perto(n.obtido, n.min)).map((n) => n.base);
        const noLimiteIng = (res.restricoes ?? []).flatMap((r) => {
            if (unidade.get(r.nome) !== 'fração' || !perto(r.valor_calculado, r.valor_restricao))
                return [];
            const m = r.nome.match(/^(.*) (fix[oa]|m[ií]nim[oa]|m[aá]xim[oa])$/i);
            if (!m)
                return [];
            const tipo = m[2].toLowerCase();
            return [`${m[1]} (${tipo.startsWith('fix') ? 'fixo em' : /^m[ií]n/.test(tipo) ? 'mínimo de' : 'máximo de'} ${fracao(r.valor_restricao)})`];
        });
        const fora = (modelo.variaveis ?? []).map((v) => v.nome).filter((n) => !itens.some((i) => i.nome === n));
        return { maior, posicao, total: itens.length, noMinimo, noLimiteIng, fora };
    })();
    const juntar = (l) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

    useEffect(() => parar, []);
    function ouvirReceita() {
        const kgFalado = String(kg).replace('.', ' vírgula ');
        falar(`Receita para produzir ${kgFalado} quilos de ração. O custo é de ${reaisFalado(res.valor_objetivo)} por quilo, e ${reaisFalado(res.valor_objetivo * kg)} no total. Use: ${itens.map((v) => `${pesoFalado(v.valor * kg)} de ${v.nome}`).join('; ')}.`);
    }
    function baixarCsv() {
        const linhas = [['Ingrediente', '% da ração', `Quantidade (kg) para ${num(kg)} kg`, 'Custo de cada ingrediente (R$)']];
        for (const v of itens)
            linhas.push([v.nome, num(v.valor * 100), num(v.valor * kg), num(v.valor * kg * (preco.get(v.nome) ?? 0))]);
        linhas.push(['Total', num(itens.reduce((t, v) => t + v.valor, 0) * 100), num(kg), num(res.valor_objetivo * kg)]);
        // ";" e BOM para o Excel em português abrir com acentos e colunas certas
        const csv = linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `receita-${(problema?.nome ?? 'racao').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        avisos.sucesso('Arquivo CSV gerado. Abra no Excel.');
    }

    return (<Shell ativo="dashboard" aoNavegar={aoNavegar} aoSair={aoSair} extra={<button className="voltar" onClick={aoVoltar}>← Início</button>}>

      <div className="so-impressao">
        <strong>SuínoNutri — Receita de ração</strong>
        <span>{getUsuario()?.nome} • gerado em {new Date().toLocaleDateString('pt-BR')}</span>
      </div>
      <div className="dash-cabecalho">
        <div>
          <h1>Resultado</h1>
          <p className="sub">{problema ? problema.nome : '…'}</p>
        </div>
        {otimo && (<div className="cab-acoes-sempre no-print">
          {vozSuportada() && <button className="btn-sec" onClick={ouvirReceita}>🔊 Ouvir a receita</button>}
          <button className="btn-sec" onClick={baixarCsv}>Baixar CSV</button>
          <button className="btn-topo" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>)}
      </div>

      {otimo && <Ajuda passos={[
        'O quadro verde do topo mostra quanto custa 1 kg desta ração.',
        'Em "Quero produzir", digite quantos kg de ração você vai fazer. A tabela mostra quanto de cada ingrediente você precisa pesar.',
        'A coluna verde "Quantidade necessária" é a que você usa na hora de misturar.',
        'Mais abaixo, as exigências nutricionais mostram se a ração cumpre o que você pediu.',
      ]} dica={'"No limite" é normal: a ração mais barata usa só o mínimo necessário de cada nutriente.'} />}

      {erro && <div className="erro">{erro}</div>}
      {res === undefined && !erro && <div className="vazio">Carregando…</div>}
      {res === null && <div className="aviso">Esta formulação ainda não foi calculada.</div>}

      {res && !otimo && (<div className="erro">
          {res.status === 'INVIAVEL'
                ? 'Resultado inviável: não existe uma ração que atenda a todas as exigências com esses ingredientes. Veja abaixo o que foi usado. Tente liberar mais ingredientes, aumentar os limites máximos ou ampliar a faixa das exigências.'
                : res.status === 'ILIMITADO'
                    ? 'O cálculo não encontrou um limite para o custo. Revise os dados informados.'
                    : 'Não foi possível calcular essa formulação. Revise os dados e tente de novo.'}
        </div>)}

      {uso && (<>
          <div className="secao">
            <h2>Ingredientes usados</h2>
            <p className="dica">Estes foram os {uso.ingredientes.length} ingredientes desta formulação, com o preço de 1 kg e o limite de cada um na ração.</p>
            <div className="tabela-wrap">
              <table>
                <thead><tr><th style={{ textAlign: 'left' }}>Ingrediente</th><th>Preço (por kg)</th><th>Limite na ração</th></tr></thead>
                <tbody>
                  {uso.ingredientes.map((i) => (<tr key={i.nome}>
                    <td style={{ textAlign: 'left' }}>{i.nome}</td>
                    <td>{brl(i.preco ?? 0)}</td>
                    <td>{i.limite}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="secao conferencia">
            <h2>Exigências nutricionais usadas</h2>
            {impossiveis.length > 0
                ? <p className="resumo-exi fora">✗ {impossiveis.length === 1 ? 'Esta exigência não pode ser cumprida' : `${impossiveis.length} exigências não podem ser cumpridas`} com estes ingredientes.</p>
                : <p className="dica">Cada exigência, sozinha, pode ser cumprida. O problema está na combinação delas com os limites dos ingredientes: tente ampliar as faixas ou liberar mais ingredientes.</p>}
            {uso.exigencias.length === 0
                ? <p className="dica">Nenhuma exigência nutricional foi usada nesta formulação.</p>
                : (<div className="tabela-wrap">
                  <table>
                    <thead><tr><th style={{ textAlign: 'left' }}>Nutriente</th><th>Exigido</th><th>Maior teor entre os ingredientes</th><th>Situação</th></tr></thead>
                    <tbody>
                      {uso.exigencias.map((e) => (<tr key={e.base}>
                        <td style={{ textAlign: 'left' }}>{e.base}</td>
                        <td>{faixaTexto(e.min, e.max)} {e.unidade}</td>
                        <td>{num(e.maior)} {e.unidade}</td>
                        <td>{e.motivo
                            ? <span className="situacao fora" title={e.motivo}>✗ Impossível</span>
                            : <span className="situacao ok">✓ Possível</span>}
                          {e.motivo && <div className="dica">{e.motivo}</div>}</td>
                      </tr>))}
                    </tbody>
                  </table>
                </div>)}
          </div>
        </>)}

      {otimo && res && (<>
          <section className="custos">
            <div className="custo-card custo-principal">
              <p>Custo da ração por kg</p>
              <strong>{brl(res.valor_objetivo)}</strong>
              <small>valor exato: R$ {num(res.valor_objetivo, 4)}</small>
            </div>
            <div className="custo-card">
              <p>Custo total para {num(kg)} kg</p>
              <strong>{brl(res.valor_objetivo * kg)}</strong>
              <small>muda com a quantidade abaixo</small>
            </div>
            <div className="custo-card">
              <p>Custo por tonelada</p>
              <strong>{brl(res.valor_objetivo * 1000)}</strong>
              <small>1.000 kg de ração</small>
            </div>
          </section>

          <div className="secao">
            <h2>Receita</h2>
            <label className="producao">
              <span>Quero produzir</span>
              <input inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} aria-label="Quantidade de ração a produzir, em kg"/>
              <span>kg de ração</span>
            </label>
            <div className="tabela-wrap">
              <table>
                <thead><tr>
                  <th style={{ textAlign: 'left' }}>Ingrediente</th>
                  <th>% da ração</th>
                  <th className="col-qtd">Quantidade necessária de cada ingrediente</th>
                  <th>Custo de cada ingrediente</th>
                  <th title="Quanto cada ingrediente pesa no custo total da ração">% do custo</th>
                </tr></thead>
                <tbody>
                  {itens.map((v) => {
                    const q = qtd(v.valor * kg);
                    return (<tr key={v.id_variavel}>
                      <td style={{ textAlign: 'left' }}>{v.nome}</td>
                      <td>{num(v.valor * 100)} %</td>
                      <td className="col-qtd"><b>{q.n}</b> {q.u}</td>
                      <td>{brl(v.valor * kg * (preco.get(v.nome) ?? 0))}</td>
                      <td>{num(((v.valor * (preco.get(v.nome) ?? 0)) / res.valor_objetivo) * 100)} %</td>
                    </tr>);
                  })}
                  <tr className="total">
                    <td style={{ textAlign: 'left' }}>Total</td>
                    <td>{num(itens.reduce((t, v) => t + v.valor, 0) * 100)} %</td>
                    <td className="col-qtd"><b>{num(kg)}</b> kg</td>
                    <td>{brl(res.valor_objetivo * kg)}</td>
                    <td>100,00 %</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="secao conferencia">
            <h2>Exigências nutricionais</h2>
            {nutrientes.length === 0
                ? <p className="dica">Nenhuma exigência nutricional foi usada nesta formulação.</p>
                : (<>
                  <p className={`resumo-exi ${nutrientes.every((n) => n.ok) ? 'ok' : 'fora'}`}>
                    {nutrientes.every((n) => n.ok)
                        ? `✓ ${nutrientes.length} de ${nutrientes.length} exigências atendidas`
                        : `✗ ${nutrientes.filter((n) => !n.ok).length} exigência(s) não atendida(s)`}
                  </p>
                  <div className="tabela-wrap">
                    <table>
                      <thead><tr>
                        <th style={{ textAlign: 'left' }}>Nutriente</th><th>Exigido</th><th>Obtido na ração</th><th>Situação</th>
                      </tr></thead>
                      <tbody>
                        {nutrientes.map((n) => {
                            const st = situacao(n);
                            const exigido = n.min != null && n.max != null ? `${num(n.min)} a ${num(n.max)}`
                                : n.min != null ? `mínimo ${num(n.min)}` : `máximo ${num(n.max)}`;
                            return (<tr key={n.base}>
                              <td style={{ textAlign: 'left' }}>{n.base}</td>
                              <td>{exigido} {n.unidade}</td>
                              <td className="obtido"><b>{num(n.obtido)}</b> {n.unidade}</td>
                              <td><span className={`situacao ${st.classe}`}>{st.texto}</span></td>
                            </tr>);
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="dica">"No limite" é esperado: a ração de menor custo usa o mínimo exigido de cada nutriente, sem gastar a mais.</p>
                </>)}
          </div>
          {porque && (<div className="secao porque-secao">
            <h2>Por que essa receita?</h2>
            <p className="dica">O sistema não escolhe a quantidade de cada ingrediente "no olho": ele procura a combinação de menor custo que cumpre todas as exigências. Neste resultado:</p>
            <ul className="porque">
              <li><b>{porque.maior.nome}</b> é o que mais entra, com {fracao(porque.maior.valor)} da ração. Ele custa {brl(preco.get(porque.maior.nome) ?? 0)} por kg ({porque.posicao === 1 ? 'o mais barato' : `o ${porque.posicao}º mais barato`} dos {porque.total} ingredientes usados). Com estas exigências, essa é a combinação mais barata.</li>
              {porque.noMinimo.length > 0 && <li>As exigências <b>{juntar(porque.noMinimo)}</b> ficaram exatamente no mínimo. São elas que definem a receita: a ração mais barata usa só o necessário de cada nutriente.</li>}
              {porque.noLimiteIng.length > 0 && <li>Estes ingredientes chegaram ao limite que você definiu: {juntar(porque.noLimiteIng)}.</li>}
              {porque.fora.length > 0 && <li>Não entraram: {juntar(porque.fora)}. O sistema não precisou deles para cumprir as exigências com o menor custo.</li>}
              <li>Se o preço de um ingrediente mudar, ou uma exigência que está no limite ficar mais alta, o sistema recalcula e a receita e o custo podem mudar.</li>
            </ul>
          </div>)}
        </>)}

      <button className="btn-nova" onClick={aoNova}>
        <span style={{ fontSize: 38, lineHeight: 1, fontWeight: 300 }}>+</span> Nova Otimização
      </button>
    </Shell>);
}
