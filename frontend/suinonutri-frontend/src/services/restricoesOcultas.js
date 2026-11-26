// As 5 restrições padrão vivem no código (não no banco), então "excluir" uma delas é guardar que a pessoa
// a tirou da lista. Fica salvo neste navegador, por usuário, como as preferências de acessibilidade.
import { getUsuario } from './api'

const chave = () => `suinonutri_restricoes_ocultas_${getUsuario()?.id_usuario ?? 'sem-usuario'}`

export function getOcultas() {
  try {
    const v = JSON.parse(localStorage.getItem(chave()))
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

function gravar(lista) {
  try { localStorage.setItem(chave(), JSON.stringify(lista)) } catch { /* sem armazenamento: vale só nesta visita */ }
}

export const ocultarPadrao = (nutriente) => gravar([...new Set([...getOcultas(), nutriente])])
export const reexibirPadrao = (nutriente) => gravar(getOcultas().filter((n) => n !== nutriente))
export const restaurarPadroes = () => gravar([])
