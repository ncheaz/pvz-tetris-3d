import './styles/main.css';

export function bootstrapApp() {
  const hud = document.getElementById('hud-root');
  if (hud) {
    hud.innerHTML = '<main class="boot-banner"><h1>Lawnfall: Plants vs. Zombies 3D Tetris</h1><p>Bootstrap ready.</p></main>';
  }
}

if (typeof document !== 'undefined') {
  bootstrapApp();
}
