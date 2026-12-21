import type { Metadata } from 'next';
import './studio.css';
import './globals.css';



export const metadata: Metadata = {
  title: 'ARX AI',
  description: 'ARX AI: voice, vision, 3D anatomy, live globe and drawing',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className="h-full">
      <body className={`h-full bg-arx-dark text-arx-text selection:bg-arx-accent/30`}>
        {children}
      </body>
    </html>
  );
}
