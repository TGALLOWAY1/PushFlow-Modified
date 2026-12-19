import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Brand } from './Brand';

export function ToolHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const navigate = useNavigate();
  return (
    <header className="studio-nav tool-header">
      <Brand />
      <button className="pf-btn pf-btn-subtle" onClick={() => navigate('/')}>
        <ArrowLeft size={15} aria-hidden="true" /> Library
      </button>
      <h1 className="font-headline font-bold text-pf-xl tracking-tight">{title}</h1>
      {subtitle && <span className="ml-auto text-text-tertiary text-pf-sm">{subtitle}</span>}
    </header>
  );
}
