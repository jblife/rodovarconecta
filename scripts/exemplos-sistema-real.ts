/**
 * EXEMPLOS DE DEMONSTRAÇÃO NO SISTEMA REAL
 *
 * Cadastra no servidor da empresa (já ligado, porta 3001) os mesmos exemplos do ambiente
 * de demonstração: contas *.demo@rodovar.com.br por setor e registros "(Demo)" em cada página.
 *
 * Antes de cadastrar qualquer coisa faz um backup completo e verificado pelo próprio sistema.
 * Para tirar os exemplos depois: Administração → Backups → restaurar esse backup.
 *
 * Uso (com o servidor LIGADO):  npm.cmd run exemplos-reais
 * Pede a senha do administrador escondida e a palavra EXEMPLOS para confirmar.
 */
process.env.RODOVAR_EXEMPLOS_REAIS = '1';
await import('./demo-ambiente.ts');
