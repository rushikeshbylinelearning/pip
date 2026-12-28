export type FinderInput = {
  first: string;
  last: string;
  domain?: string;
  company?: string;
  linkedinUrl?: string;
};

export type FinderResult = {
  email: string | null;
  confidence: number | null;
  sourceInfo?: Record<string, unknown>;
};

export interface FinderProvider {
  readonly name: string;
  readonly costPerFound: number;
  readonly chargesOnlyWhenFound: boolean;
  find(input: FinderInput): Promise<FinderResult>;
  health(): Promise<{ ok: boolean; message?: string }>;
}
