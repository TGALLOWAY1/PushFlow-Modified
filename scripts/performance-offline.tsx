import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PerformanceGallery from '../src/ui/performance/PerformanceGallery';
import '../src/index.css';

declare const SOURCES: Record<string, string>;

createRoot(document.getElementById('root')!).render(
  <MemoryRouter>
    <Routes>
      <Route path="/performances/:songId?" element={<PerformanceGallery sources={SOURCES} />} />
      <Route path="/" element={<PerformanceGallery sources={SOURCES} />} />
    </Routes>
  </MemoryRouter>,
);
