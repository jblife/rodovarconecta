/** Ponte leve para abrir o perfil de um colaborador (com mensagens) a partir de qualquer tela. */
export const OPEN_PROFILE_EVENT = 'rodovar:abrir-perfil';
export const OPEN_PROFILE_STORAGE_KEY = 'rodovar_abrir_perfil';

export function requestOpenCollaboratorProfile(employeeId: string): void {
  try {
    sessionStorage.setItem(OPEN_PROFILE_STORAGE_KEY, employeeId);
  } catch {
    /* sem storage */
  }
  window.dispatchEvent(new CustomEvent(OPEN_PROFILE_EVENT, { detail: employeeId }));
}

export const OPEN_CONVERSATION_EVENT = 'rodovar:abrir-conversa';
export const OPEN_CONVERSATION_STORAGE_KEY = 'rodovar_abrir_conversa';

/** Pede para a página Mensagens abrir a conversa com um colaborador. */
export function requestOpenConversation(employeeId: string): void {
  try {
    sessionStorage.setItem(OPEN_CONVERSATION_STORAGE_KEY, employeeId);
  } catch {
    /* sem storage */
  }
  window.dispatchEvent(new CustomEvent(OPEN_CONVERSATION_EVENT, { detail: employeeId }));
}
