import Link from 'next/link'

export function BrandLockup({ href = '/', className = '' }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={`brand-lockup ${className}`.trim()}>
      <img className="brand-logo-image" src="https://i.postimg.cc/02DFt6W7/Untitled-Design-(22).png" alt="Carmel Diwali" />
      <span className="brand-name">Carmel <b>Diwali</b></span>
    </Link>
  )
}
