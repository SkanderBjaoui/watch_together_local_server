import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/noto-sans-arabic';
import './globals.css';
import { ToastProvider } from '@/components/ui/Toast';

export const metadata: Metadata = { title: 'WatchTogether', description: 'Your private cinema' };
export const viewport: Viewport = { themeColor: '#08090c', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
