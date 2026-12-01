// Production LAN entry point, shared by npm start and npm run start:lan.
// Atrás de nginx no mesmo servidor, use HOST=127.0.0.1 para não expor a porta diretamente.
process.env.HOST ||= '0.0.0.0';
process.env.PORT ||= '3000';
process.env.NODE_ENV = 'production';
await import('../server.ts');
