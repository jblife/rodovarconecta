import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: [
        'react',
        'react-dom',
      ],
      alias: {
        '@': path.resolve(import.meta.dirname || process.cwd(), '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // O ajudante do Vite que carrega as páginas sob demanda fica no pacote que já abre com o portal.
              // Antes ele caía no pacote de PDF e a abertura baixava os 400 KB do jsPDF sem ninguém gerar PDF.
              { name: 'vendor-react', test: /vite[\/]preload-helper|node_modules[\/](react|react-dom|scheduler)[\/]/, priority: 40 },
              { name: 'vendor-icons', test: /node_modules[\/]lucide-react[\/]/, priority: 30 },
              { name: 'vendor-pdf', test: /node_modules[\/]jspdf[\/]/, priority: 20 },
              { name: 'vendor-motion', test: /node_modules[\/]motion[\/]/, priority: 20 },
            ],
          },
        },
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      // Não vigiar dados nem backups: com muitos fretes (centenas de milhares de arquivos em data/)
      // a vigilância sozinha consumia gigabytes de memória e travava o portal em modo de desenvolvimento.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/data/**',
                '**/data-*/**',
                '**/backups/**',
                '**/_backup*/**',
                '**/_dados_sensiveis_fora_do_public/**',
                '**/dist/**',
                '**/public/uploads/**',
                '**/*.migrado',
              ],
            },
    },
  };
});
