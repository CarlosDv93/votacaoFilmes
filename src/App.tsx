import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Inicio } from './paginas/Inicio';
import { Admin } from './paginas/Admin';
import { Overlay } from './paginas/Overlay';
import { Votar } from './paginas/Votar';
import { NaoEncontrado } from './paginas/NaoEncontrado';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="/admin/:adminSlug" element={<Admin />} />
        <Route path="/v/:slug" element={<Votar />} />
        <Route path="/overlay/:slug" element={<Overlay />} />
        <Route path="*" element={<NaoEncontrado />} />
      </Routes>
    </BrowserRouter>
  );
}
