const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** Gera um código aleatório de 4 caracteres alfanuméricos. Ex: "B4K9" */
export function generateTableCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CHARS.charAt(Math.floor(Math.random() * CHARS.length));
  }
  return code;
}

/** Gera um código único verificando contra os já existentes. */
export function generateUniqueCode(existingCodes: Set<string>): string {
  let attempts = 0;
  let code = generateTableCode();

  while (existingCodes.has(code)) {
    code = generateTableCode();
    if (++attempts > 100) {
      throw new Error('Não foi possível gerar um código único.');
    }
  }

  return code;
}
