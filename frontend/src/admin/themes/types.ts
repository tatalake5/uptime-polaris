import type {
  ThemeLayoutBlockDeclaration,
  ThemeLayoutBlockRef,
  ThemeLayoutDeclaration,
  ThemeLayoutPresetDeclaration,
  ThemeLayoutView,
} from '../../../../shared/theme-layout';

export type {
  ThemeLayoutBlockDeclaration,
  ThemeLayoutBlockRef,
  ThemeLayoutDeclaration,
  ThemeLayoutPresetDeclaration,
  ThemeLayoutView,
};

export interface ThemeOption {
  key: string; label: string;
  type: 'string' | 'textarea' | 'color' | 'number' | 'boolean' | 'select' | 'monitor' | 'agent';
  default?: string | number | boolean;
  choices?: string[];
  choiceLabels?: Record<string, string>;
  description?: string; min?: number; max?: number; step?: number;
}
export interface ThemeDefinition {
  id: string; name: string; target: 'monitor' | 'agent' | 'ai'; entry: string;
  capabilities: string[]; options: ThemeOption[]; available: boolean;
  layout?: ThemeLayoutDeclaration;
}
export interface ThemeManifest {
  schema: 2; id: string; short: string; name: string; version: string;
  description?: string; author?: string; themes: ThemeDefinition[];
}
export interface InstalledTheme {
  id: string; short: string; name: string; version: string; description: string | null;
  author: string | null; sourceUrl: string | null; supported: boolean;
  versions: Array<{ versionKey: string; version: string; prefix: string; themes: ThemeDefinition[] }>;
}
export interface InstallResult {
  ok: true; short: string; versionKey: string; manifest: ThemeManifest; files: number; bytes: number;
}
export interface ThemePreview {
  id: string; versionKey: string; prefix: string; manifest: ThemeManifest;
  definition: ThemeDefinition; values: Record<string, unknown>; headCode: string; contentHtml: string;
}
export interface ThemeStoreSource {
  url: string;
  name?: string;
  enabled: boolean;
  builtin?: boolean;
}
export interface ThemeStoreItem {
  id: string;
  short: string;
  name: string;
  description?: string;
  author?: string;
  homepage?: string;
  repository?: string;
  version: string;
  downloadUrl: string;
  sha256?: string;
  previewImage?: string;
  screenshots?: string[];
  targets: Array<'monitor' | 'agent' | 'ai'>;
  tags?: string[];
  verified?: boolean;
  minPolarisVersion?: string;
  updatedAt?: string;
  sourceUrl: string;
  installed: boolean;
  installedVersion: string | null;
  updateAvailable: boolean;
}
export interface ThemeStoreError {
  url: string;
  error: string;
}
export interface ThemeStoreResponse {
  sources: ThemeStoreSource[];
  items: ThemeStoreItem[];
  errors?: ThemeStoreError[];
}
