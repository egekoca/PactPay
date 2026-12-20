import { useEffect, useRef } from 'react'
import { activate, fullScreenTriangle, linkProgram } from './gl.ts'
import { fragmentSource, vertexSource } from './shaders.ts'

// Adapted from the Aurora background in ReactBits (MIT). Rewritten for the PactPay palette with
// no Tailwind, no third party dependency and a static gradient fallback when WebGL2 is absent.
export type AuroraFieldProps = { stops?: readonly [string, string, string]; height?: number }

type Rgb = readonly [number, number, number]

const defaultStops: readonly [string, string, string] = ['#e62030', '#5b1420', '#92959e']

function toRgb(hex: string): Rgb {
  const value = hex.replace('#', '')
  const read = (at: number) => Number.parseInt(value.slice(at, at + 2), 16) / 255
  return [read(0), read(2), read(4)]
}

function palette(stops: readonly [string, string, string]): Float32Array {
  const flat = new Float32Array(9)
  stops.forEach((stop, index) => {
    flat.set(toRgb(stop), index * 3)
  })
  return flat
}

type Scene = Readonly<{
  gl: WebGL2RenderingContext
  canvas: HTMLCanvasElement
  container: HTMLElement
  stops: Float32Array
  height: number
}>

function paint(scene: Scene, uniforms: Readonly<Record<string, WebGLUniformLocation | null>>) {
  return (seconds: number, pointerX: number, reach: number) => {
    const { gl, canvas, stops, height } = scene
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(uniforms.uResolution ?? null, canvas.width, canvas.height)
    gl.uniform1f(uniforms.uTime ?? null, seconds)
    gl.uniform3fv(uniforms.uStops ?? null, stops)
    gl.uniform1f(uniforms.uHeight ?? null, height)
    gl.uniform1f(uniforms.uGlow ?? null, 0.6)
    gl.uniform2f(uniforms.uPointer ?? null, pointerX, reach)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}

function resizeTo(scene: Scene) {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.max(1, scene.container.clientWidth)
  const height = Math.max(1, scene.container.clientHeight)
  scene.canvas.width = Math.max(1, Math.round(width * ratio))
  scene.canvas.height = Math.max(1, Math.round(height * ratio))
}

function run(scene: Scene): () => void {
  const linked = linkProgram(scene.gl, vertexSource, fragmentSource)
  const vao = fullScreenTriangle(scene.gl)
  if (!linked) return () => undefined
  activate(scene.gl, linked.program, vao)
  const draw = paint(scene, linked.uniforms)
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const pointer = { x: 0, reach: 0 }
  let frame = 0
  let started = 0

  const tick = (now: number) => {
    if (!started) started = now
    resizeTo(scene)
    draw(still ? 6 : (now - started) / 1000, pointer.x, pointer.reach)
    frame = still ? 0 : requestAnimationFrame(tick)
  }
  const follow = (event: PointerEvent) => {
    const box = scene.container.getBoundingClientRect()
    pointer.x = (event.clientX - box.left - box.width / 2) / Math.max(1, box.height)
    pointer.reach = 1
  }
  const leave = () => {
    pointer.reach = 0
  }
  scene.container.addEventListener('pointermove', follow)
  scene.container.addEventListener('pointerleave', leave)
  frame = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(frame)
    scene.container.removeEventListener('pointermove', follow)
    scene.container.removeEventListener('pointerleave', leave)
    scene.gl.deleteProgram(linked.program)
  }
}

export function AuroraField({ stops = defaultStops, height = 0.5 }: AuroraFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return undefined
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true })
    // Without WebGL2 the CSS gradient underneath is the whole picture, so nothing is missing.
    if (!gl) return undefined
    const scene: Scene = { gl, canvas, container, stops: palette(stops), height }
    return run(scene)
  }, [stops, height])

  return (
    <div className="aurora" ref={containerRef} aria-hidden="true">
      <canvas className="auroraCanvas" ref={canvasRef} />
    </div>
  )
}
