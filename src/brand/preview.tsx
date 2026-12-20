import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { brandName, PactPayLogo, type PactPayLogoProps } from './PactPayLogo'
import '../../design/pactpay.css'
import './preview.css'

const surfaces = { light: 'Açık zemin', dark: 'Koyu zemin', mono: 'Tek renk' } as const
const brand = `${import.meta.env.BASE_URL}brand`
const palette = [
  ['Kanat kırmızısı', '#E62030'],
  ['Mürekkep siyahı', '#101012'],
  ['Gaga grisi', '#92959E'],
  ['Sayfa zemini', '#F5F5F6'],
] as const
type Surface = keyof typeof surfaces
type Variant = 'logo' | 'mark'
type ControlsProps = {
  surface: Surface
  variant: Variant
  setSurface: (next: Surface) => void
  setVariant: (next: Variant) => void
}
function Controls({ variant, setVariant, surface, setSurface }: ControlsProps) {
  return (
    <section className="tools" aria-label="Önizleme ayarları">
      <fieldset aria-label="Biçim">
        <button type="button" aria-pressed={variant === 'logo'} onClick={() => setVariant('logo')}>
          Yatay logo
        </button>
        <button type="button" aria-pressed={variant === 'mark'} onClick={() => setVariant('mark')}>
          Simge
        </button>
      </fieldset>
      <fieldset aria-label="Zemin">
        {Object.entries(surfaces).map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={surface === id}
            onClick={() => setSurface(id as keyof typeof surfaces)}
          >
            {label}
          </button>
        ))}
      </fieldset>
    </section>
  )
}

function Preview() {
  const [surface, setSurface] = useState<Surface>('light')
  const [variant, setVariant] = useState<Variant>('logo')
  const name = brandName(variant, surface)
  const props: PactPayLogoProps = { surface, variant, basePath: brand }
  return (
    <div className="pp library">
      <header>
        <PactPayLogo width={138} style={{ maxWidth: '39%' }} basePath={brand} />
        <span>Marka kılavuzu &nbsp; / &nbsp; 3.0</span>
      </header>
      <main>
        <h1>Logo ve simge</h1>
        <p>Logoyu kullanacağın zemini seç. Küçük alanlar için penguen simgesini indir.</p>
        <Controls
          variant={variant}
          surface={surface}
          setVariant={setVariant}
          setSurface={setSurface}
        />
        <div className={`stage ${surface}`}>
          <PactPayLogo {...props} width={variant === 'logo' ? 580 : 200} />
        </div>
        <div className="downloads">
          <code aria-live="polite">{name}.svg</code>
          <div>
            <a href={`${brand}/${name}.png`} download>
              PNG indir
            </a>
            <a href={`${brand}/${name}.svg`} download>
              SVG indir
            </a>
          </div>
        </div>
        <h2>Renkler</h2>
        <div className="palette">
          {palette.map(([label, color]) => (
            <article key={label}>
              <i style={{ backgroundColor: color }} />
              <strong>{label}</strong>
              <code>{color}</code>
            </article>
          ))}
        </div>
        <h2>Küçük boyutlar</h2>
        <div className={`sizes ${surface}`}>
          {[16, 24, 32, 48, 64].map((width) => (
            <div key={width}>
              <PactPayLogo {...props} variant="mark" width={width} decorative />
              <span>{width} px</span>
            </div>
          ))}
        </div>
        <footer>PactPay · Ödeme ekranlarında açık durum etiketleri kullan.</footer>
      </main>
    </div>
  )
}
const root = document.getElementById('root')
if (!root) throw new Error('Missing preview root')
createRoot(root).render(<Preview />)
