// Tipo do contexto que o server.ts entrega aos módulos de rotas (só tipo: não cria dependência em tempo de execução).
export type RouteContext = ReturnType<typeof import('../../../server.ts').buildRouteContext>;
