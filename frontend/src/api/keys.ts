/**
 * Clés de cache TanStack Query, centralisées pour que les invalidations
 * restent cohérentes entre les écrans.
 */
export interface ApplicationFilters {
  status?: string;
  contract_type?: string;
  q?: string;
  sort?: string;
  analysis_todo?: boolean;
}

export interface NoteFilters {
  kind?: string;
  application_id?: string;
  q?: string;
}

export const queryKeys = {
  config: ['config'] as const,
  me: ['auth', 'me'] as const,
  profile: ['profile'] as const,
  cvImport: ['profile', 'import'] as const,
  aiSettings: ['ai', 'settings'] as const,
  dashboard: ['dashboard'] as const,
  progress: ['stats', 'progress'] as const,
  applications: {
    all: ['applications'] as const,
    list: (filters: ApplicationFilters) => ['applications', 'list', filters] as const,
    /** Pages chargées d'une liste filtrée ; sans argument, celles de toutes les listes. */
    pages: (...list: [] | [query: string, pageSize: number]) =>
      ['applications', 'pages', ...list] as const,
    detail: (id: string) => ['applications', 'detail', id] as const,
    toRead: ['applications', 'to-read'] as const,
    followUpsDue: ['applications', 'follow-ups-due'] as const,
    asking: (skill: string) => ['applications', 'asking', skill] as const,
    facets: (query: string) => ['applications', 'facets', query] as const,
    similar: (offer: Record<string, string>) => ['applications', 'similar', offer] as const,
    comparison: (first: string, second: string) =>
      ['applications', 'comparison', ...[first, second].sort()] as const,
  },
  savedFilters: ['saved-filters'] as const,
  messages: (applicationId: string) => ['messages', applicationId] as const,
  skills: ['skills'] as const,
  certifications: ['certifications'] as const,
  certificationSearch: (q: string) => ['certification-search', q] as const,
  priorities: ['priorities'] as const,
  jobSearches: {
    all: ['job-searches'] as const,
    list: ['job-searches', 'list'] as const,
    details: ['job-searches', 'detail'] as const,
    detail: (id: string) => ['job-searches', 'detail', id] as const,
  },
  jobOffer: (id: string) => ['job-offers', id] as const,
  towns: (q: string) => ['towns', q] as const,
  notifications: ['notifications'] as const,
  alertSettings: ['alert-settings'] as const,
  agents: ['agents'] as const,
  /** Sous `agents` : renommer ou retirer un agent change aussi ses mots. */
  agentWords: ['agents', 'words'] as const,
  searchProposals: ['agents', 'proposals'] as const,
  agentRequest: (request: string) => ['agent-request', request] as const,
  searchReview: ['stats', 'search'] as const,
  notes: {
    all: ['notes'] as const,
    list: (filters: NoteFilters) => ['notes', 'list', filters] as const,
    detail: (id: string) => ['notes', 'detail', id] as const,
  },
  stories: {
    all: ['stories'] as const,
    list: (q: string) => ['stories', 'list', q] as const,
  },
  realInterviews: {
    all: ['real-interviews'] as const,
    list: (applicationId: string | null) =>
      ['real-interviews', 'list', applicationId ?? 'all'] as const,
  },
  assistant: {
    all: ['assistant'] as const,
    list: ['assistant', 'list'] as const,
    detail: (id: string) => ['assistant', 'detail', id] as const,
  },
  mockInterviews: {
    all: ['mock-interviews'] as const,
    list: (status: string | null) => ['mock-interviews', 'list', status ?? 'all'] as const,
    detail: (id: string) => ['mock-interviews', 'detail', id] as const,
  },
};
