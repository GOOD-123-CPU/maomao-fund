// Server defaults only. Supply API keys through environment variables.
export const BAKED_LLM = {
  deepseek: {
    apiKeys: [] as string[],
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
  },
  mimo: {
    apiKeys: [] as string[],
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
  },
} as const
