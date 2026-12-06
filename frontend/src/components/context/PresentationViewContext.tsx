import { createContext, useContext } from 'react';
import type { PageLayoutConfig } from '@/lib/page-layout';

export interface PresentationView {
  aiEnabled: boolean; aiOnMonitorPage: boolean;
  kind: 'monitor' | 'agent' | 'ai'; enabled: boolean; configured: boolean;
  layout: 'cards' | 'list'; density: 'compact' | 'normal' | 'comfortable';
  columns: number; width: number; radius: number; accent: string; locale: string;
  colorMode: 'system' | 'light' | 'dark';
  showHistory: boolean; showLatency: boolean; showAvailability: boolean; showExpiry: boolean; showCountry: boolean;
  pageLayout?: PageLayoutConfig | null;
}
export const PresentationViewContext = createContext<PresentationView | null>(null);
export const usePresentationView = () => useContext(PresentationViewContext);
