// Tipo do contexto que o motor de fretes entrega aos módulos de rotas (só tipo, sem efeito em tempo de execução).
export type FreightRouteContext = ReturnType<typeof import('../unifiedFreightEngine.ts').buildFreightRouteContext>;
