// Läuft vor dem ersten Zeichnen, damit das gewählte Farbschema nicht aufblitzt.
try {
  const t = JSON.parse(localStorage.getItem('andotube') || '{}').settings?.theme;
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
} catch { /* Standard: Einstellung des Geräts */ }
