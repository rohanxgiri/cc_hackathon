import { Slot } from '@radix-ui/react-slot'
import { AlertCircle, HelpCircle, LoaderCircle } from 'lucide-react'
import { useId } from 'react'
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export const cn = (...classes: (string | false | undefined)[]) => twMerge(clsx(classes))

export function Button({ className, variant = 'primary', size = 'normal', asChild, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost'; size?: 'small' | 'normal'; asChild?: boolean }) {
  const Component = asChild ? Slot : 'button'
  return <Component className={cn('button', `button-${variant}`, `button-${size}`, className)} type={asChild ? undefined : props.type ?? 'button'} {...props} />
}

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'green' | 'teal' | 'amber' | 'red' | 'blue' }) {
  return <span className={cn('badge', `badge-${tone}`, className)} {...props} />
}

export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('panel', className)} {...props} />
}

export function PanelHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="panel-header"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
}

export function PageHeading({ title, description, action }: { title?: string; description: string; action?: ReactNode }) {
  return <header className={cn('page-heading', !title && 'page-intro')}><div>{title && <h2>{title}</h2>}<p>{description}</p></div>{action && <div className="heading-action">{action}</div>}</header>
}

export function Help({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return <span className="help"><button type="button" aria-label={`About ${label}`} aria-describedby={id}><HelpCircle size={14} /></button><span id={id} role="tooltip">{children}</span></span>
}

export function Metric({ label, value, detail, icon, tone = 'neutral', help }: { label: string; value: ReactNode; detail?: ReactNode; icon?: ReactNode; tone?: 'neutral' | 'teal' | 'red' | 'amber' | 'blue'; help?: string }) {
  return <Panel className={`metric metric-${tone}`}><div className="metric-top"><span>{label}</span>{icon && <span className="metric-icon" aria-hidden="true">{icon}</span>}</div><strong>{value}</strong>{(detail || help) && <div className="metric-detail">{detail}{help && <Help label={label}>{help}</Help>}</div>}</Panel>
}

export function ErrorNotice({ error, children }: { error: string; children?: ReactNode }) {
  if (!error) return null
  return <div className="notice notice-error" role="alert"><AlertCircle size={18} /><span>{error}</span>{children}</div>
}

export function Loading({ label = 'Loading workspace' }: { label?: string }) {
  return <div className="empty-state loading-state" role="status"><LoaderCircle className="spinner" size={26} />{label}</div>
}

export function Empty({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="empty-state"><strong>{title}</strong>{description && <p>{description}</p>}{children}</div>
}

export const Spinner = () => <LoaderCircle size={16} className="spinner" aria-hidden="true" />
