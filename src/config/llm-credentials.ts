// Server defaults only. Supply API keys through environment variables.
export const BAKED_LLM = {
  deepseek: {
    apiKeys: [] as string[],
    model: 'DeepSeek-V4-Flash',
    baseUrl: 'https://api.866646.xyz/v1',
  },
  mimo: {
    apiKeys: [] as string[],
    model: 'deepseek-v3.2',
    baseUrl: 'https://api.866646.xyz/v1',
  },
} as const
