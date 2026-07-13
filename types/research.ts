export interface ResearchSource {
  id: number;
  title: string;
  url: string;
  snippet: string;
}

export interface ResearchRequestBody {
  query: string;
}

export interface ResearchResponseBody {
  answer: string;
  sources: ResearchSource[];
}

export interface ResearchErrorBody {
  error: string;
}