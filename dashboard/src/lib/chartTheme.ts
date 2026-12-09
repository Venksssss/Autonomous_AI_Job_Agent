import { useEffect, useState } from 'react';

export interface ChartColors {
  brand: string;
  violet: string;
  ok: string;
  warn: string;
  bad: string;
  info: string;
  grid: string;
  text: string;
  surface: string;
  series: string[];
}

const LIGHT: ChartColors = {
  brand: '#4f46e5',
  violet: '#7c3aed',
  ok: '#16a34a',
  warn: '#d97706',
  bad: '#dc2626',
  info: '#0284c7',
  grid: '#e0e4f0',
  text: '#626a82',
  surface: '#ffffff',
  series: ['#4f46e5', '#0d9488', '#d97706', '#be123c', '#0284c7', '#7c3aed', '#64748b', '#c026d3'],
};
const DARK: ChartColors = {
  brand: '#818cf8',
  violet: '#a78bfa',
  ok: '#4ade80',
  warn: '#fbbf24',
  bad: '#f87171',
  info: '#38bdf8',
  grid: '#282e46',
  text: '#949cb6',
  surface: '#111421',
  series: ['#818cf8', '#2dd4bf', '#fbbf24', '#fb7185', '#38bdf8', '#a78bfa', '#94a3b8', '#e879f9'],
};

// Recharts needs concrete colours, so follow the `dark` class on <html>.
export function useChartColors(): ChartColors {
  const read = () => document.documentElement.classList.contains('dark');
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark ? DARK : LIGHT;
}
