import { Analytics } from '@vercel/analytics/next'
import { Manrope, Geist_Mono, Cormorant_Garamond } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'

const geist = Manrope({ subsets: ['latin'], variable: '--font-geist-sans', display: 'swap', weight: ['400', '500', '600', '700', '800'] })
const brandSerif = Cormorant_Garamond({ subsets: ['latin'], variable: '--font-brand-serif', display: 'swap', weight: ['500', '600', '700'] })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' })

export const metadata: Metadata = {
  title: 'Carmel Diwali | Vendor Portal',
  description: 'Food and product vendor information and registration for the Carmel Diwali Festival of Lights.',
  applicationName: 'Carmel Diwali Vendor Portal',
  icons: { icon: 'https://i.postimg.cc/02DFt6W7/Untitled-Design-(22).png', apple: 'https://i.postimg.cc/02DFt6W7/Untitled-Design-(22).png' },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#532565',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="bg-background">
      <body className={`${geist.variable} ${geistMono.variable} ${brandSerif.variable} antialiased font-sans`}>
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
