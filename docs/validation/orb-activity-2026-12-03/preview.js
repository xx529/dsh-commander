/*
 * 浮球「任务执行中 · 卫星环绕」方案预览。
 *
 * 这里只用 Canvas 2D 做视觉模拟（球体 + 轨道 + 卫星 + 景深/遮挡/拖尾），
 * 目的是比较动效方向；不是最终实现的运行时。每个方案的推荐实现方式写在卡片和
 * README 里。坐标统一按真实壳窗口尺寸建模：窗口 76（球 60，四周 8px 透明边），
 * 方案 C 需要扩窗到 100 才有纵深空间，单独标注。
 */
'use strict'

const TAU = Math.PI * 2
const BALL_R = 30
const PERSPECTIVE = 0.0025

/** @typedef {{r:number,squash:number,period:number,dir:1|-1,roll:number,color:string,glow:string,dotR:number,trail:number,dots:number[],alpha:number}} Orbit */

const SCHEMES = [
  {
    id: 'a',
    letter: 'A',
    name: '双轨三卫星',
    sub: 'Twin-ring trio',
    window: 76,
    tech: 'CSS 3D + 逐帧 z 序',
    desc: '两条倾斜轨道反向绕行，3 颗卫星分主次；近大远小、远侧压暗，短拖尾指向运动方向。暖金 + 冷蓝，和推理态的单一青点明显区分。',
    metrics: ['3 颗点 · 2 条轨道', '倾角 69° / 76°', '7.6s / 10.4s', '拖尾 0.55rad'],
    cost: '1 个 rAF（仅 running/queued > 0 时启动），3 点 · 0 滤镜；估算 <0.4% CPU，无持续 GPU 合成层。',
    orbits: [
      {
        r: 32.4, squash: 0.36, period: 7.6, dir: 1, roll: 0.32,
        color: '#ffd39b', glow: '#ffb45f', dotR: 2.3, trail: 0.55, dots: [0.05, 0.58], alpha: 0.98,
      },
      {
        r: 30.4, squash: 0.24, period: 10.4, dir: -1, roll: -0.46,
        color: '#d6ecff', glow: '#8fc8ff', dotR: 2.0, trail: 0.42, dots: [0.38], alpha: 0.9,
      },
    ],
    pulse: null,
  },
  {
    id: 'b',
    letter: 'B',
    name: '星尘环带',
    sub: 'Dust band',
    window: 76,
    tech: 'Client SVG/CSS',
    desc: '一条宽而扁的轨道上撒 6 颗星尘，间距不等、明暗呼吸。没有明确「卫星」，更像运行中的星环；最克制、最不抢注意力。',
    metrics: ['6 颗点 · 1 条轨道', '倾角 73°', '12.8s', '拖尾 0.22rad'],
    cost: '纯 CSS/SVG 动画，浏览器合成层即可；6 点无逐帧 JS，功耗最低（估算 <0.1% CPU）。',
    orbits: [
      {
        r: 32.8, squash: 0.29, period: 12.8, dir: 1, roll: 0.2,
        color: '#ffe4b4', glow: '#ffc978', dotR: 1.75, trail: 0.22,
        dots: [0.02, 0.17, 0.31, 0.47, 0.64, 0.81], alpha: 0.92,
      },
    ],
    shimmer: { period: 3.4, amp: 0.34 },
    pulse: null,
  },
  {
    id: 'c',
    letter: 'C',
    name: '极轨双星',
    sub: 'Polar pair',
    window: 100,
    tech: 'Client Canvas + native 扩窗',
    desc: '两条接近极轨的陡峭椭圆交叉，2 颗卫星以 5.4s / 6.8s 反向掠过球面，长拖尾从球后穿出。立体感最强，但需要把球窗从 76 扩到 100。',
    metrics: ['2 颗点 · 2 条极轨', '倾角 47° / 52°', '5.4s / 6.8s', '拖尾 1.5rad'],
    cost: 'Canvas 2D 每帧 2 点 + 长拖尾；仅在有任务时 60fps。扩窗后合成面积 +73%，估算 0.5–0.9% CPU。',
    orbits: [
      {
        r: 41.5, squash: 0.66, period: 5.4, dir: 1, roll: 0.12,
        color: '#c9b8ff', glow: '#8f74ff', dotR: 2.25, trail: 1.5, dots: [0.1], alpha: 1,
      },
      {
        r: 39.5, squash: 0.58, period: 6.8, dir: -1, roll: -0.24,
        color: '#9fe4ff', glow: '#4cb8ff', dotR: 2.05, trail: 1.2, dots: [0.58], alpha: 0.95,
      },
    ],
    pulse: null,
  },
  {
    id: 'd',
    letter: 'D',
    name: '任务脉冲群',
    sub: 'Task pulse swarm',
    window: 76,
    tech: 'Client DOM + rAF',
    desc: '卫星数量 = 当前 running + queued 任务数（封顶 5），同一轨道等距分布；整组随任务节奏脉冲，任务越多环越密。数量本身成为信息。',
    metrics: ['3 颗点（随任务数 1–5）', '倾角 70°', '8.8s', '脉冲 3.4s'],
    cost: '1 个 rAF，最多 5 点；DOM transform 或 Canvas 均可。估算 0.2–0.5% CPU，任务数变化时才改节点。',
    orbits: [
      {
        r: 32.6, squash: 0.34, period: 8.8, dir: 1, roll: -0.08,
        color: '#ffcf8a', glow: '#ff9d4d', dotR: 2.05, trail: 0.5,
        dots: [0, 1 / 3, 2 / 3], alpha: 0.96,
      },
    ],
    pulse: { period: 3.4, amp: 0.28 },
  },
  {
    id: 'e',
    letter: 'E',
    name: '缓行星轨',
    sub: 'Slow star trails',
    window: 76,
    tech: 'CSS 3D',
    desc: '极扁轨道、2 颗慢速卫星（15.5s 一圈），拖尾拉成两段淡星轨。最安静，适合「有任务在跑但不想被频繁提醒」的场景。',
    metrics: ['2 颗点 · 1 条轨道', '倾角 81°', '15.5s', '拖尾 2.1rad'],
    cost: '纯 CSS 关键帧，无 JS；超长拖尾用渐变伪元素，估算 <0.1% CPU。',
    orbits: [
      {
        r: 33.1, squash: 0.155, period: 15.5, dir: 1, roll: 0.06,
        color: '#dbe7f5', glow: '#a9c7ea', dotR: 1.9, trail: 2.1, dots: [0.18, 0.68], alpha: 0.82,
      },
    ],
    pulse: null,
  },
  {
    id: 'f',
    letter: 'F',
    name: '任务数即卫星数',
    sub: 'One orbit per running task',
    window: 76,
    tech: 'Client Canvas（推荐）',
    desc: '默认 3 个 running 任务 → 3 颗卫星，每颗一条独立轨道（半径、倾角、椭圆度、速度、相位都不同）；任务数变化时逐颗淡入淡出，不是同一条轨道上摆几个点。',
    metrics: ['3 颗点 · 3 条独立轨道', '倾角 63°–80°', '7.2–11.6s', '拖尾 0.35–0.5rad'],
    cost: '1 个 rAF（running > 0 时启动），最多 5 点 · 5 条细轨；估算 0.2–0.6% CPU，无滤镜、无额外 GPU 层。',
    countMode: true,
    count: 3,
    orbits: [
      {
        r: 32.6, squash: 0.46, period: 7.2, dir: 1, roll: 0.26,
        color: '#ffd39b', glow: '#ffb45f', dotR: 2.25, trail: 0.5, dots: [0.08], alpha: 0.98,
      },
      {
        r: 31.0, squash: 0.18, period: 9.4, dir: -1, roll: -0.62,
        color: '#ffc178', glow: '#ff9d4d', dotR: 2.05, trail: 0.42, dots: [0.36], alpha: 0.94,
      },
      {
        r: 33.0, squash: 0.66, period: 10.8, dir: 1, roll: 0.02,
        color: '#ffe6c0', glow: '#ffc978', dotR: 2.0, trail: 0.38, dots: [0.68], alpha: 0.9,
      },
      {
        r: 30.4, squash: 0.34, period: 8.1, dir: -1, roll: 0.95,
        color: '#ffcf8a', glow: '#ffa85c', dotR: 1.95, trail: 0.35, dots: [0.5], alpha: 0.88,
      },
      {
        r: 32.0, squash: 0.52, period: 11.6, dir: 1, roll: -0.24,
        color: '#ffd9a8', glow: '#ffb878', dotR: 1.9, trail: 0.4, dots: [0.82], alpha: 0.86,
      },
    ],
    pulse: null,
  },
]

const REASONING = {
  id: 'reasoning',
  letter: '当前',
  name: '推理画圈（对照）',
  sub: 'Reasoning ring — 不改',
  window: 76,
  tech: '现有 CSS（保留）',
  desc: '当前 commander 回合进行中的画圈：单颗青色小卫星贴着球缘、4.6s 匀速。新方案必须和它同时出现时仍能一眼区分。',
  metrics: ['1 颗点 · 1 条圆轨', '贴球缘 r=26', '4.6s', '短拖尾'],
  cost: '现状不动。',
  orbits: [
    {
      r: 25.8, squash: 1, period: 4.6, dir: 1, roll: 0,
      color: '#d6ecff', glow: '#8fd4ff', dotR: 2.0, trail: 0.32, dots: [0.1], alpha: 1,
    },
  ],
  pulse: null,
  reference: true,
}

const ALL = [...SCHEMES, REASONING]

// ------------------------------------------------------------------ 颜色工具

function hexRgb(hex) {
  const value = hex.replace('#', '')
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

function rgba(hex, alpha) {
  const [r, g, b] = hexRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

// ------------------------------------------------------------------ 几何

function orbitPoint(orbit, theta, center) {
  const x0 = orbit.r * Math.cos(theta)
  const y0 = orbit.r * Math.sin(theta) * orbit.squash
  const z = orbit.r * Math.sin(theta) * Math.sqrt(1 - orbit.squash * orbit.squash)
  const cos = Math.cos(orbit.roll)
  const sin = Math.sin(orbit.roll)
  const x = x0 * cos - y0 * sin
  const y = x0 * sin + y0 * cos
  const p = 1 + z * PERSPECTIVE
  const sx = center + x * p
  const sy = center + y * p
  const depth = (z / orbit.r + 1) / 2
  const hidden = z < 0 && Math.hypot(sx - center, sy - center) < BALL_R * 0.985
  return { x: sx, y: sy, z, p, depth, hidden }
}

// ------------------------------------------------------------------ 球体

function drawBackdrop(ctx, view, mode) {
  if (mode === 'transparent') return
  const gradient = ctx.createRadialGradient(view * 0.5, view * 0.44, view * 0.08, view * 0.5, view * 0.55, view * 0.78)
  if (mode === 'light') {
    gradient.addColorStop(0, '#fbfcfe')
    gradient.addColorStop(0.55, '#e8eef6')
    gradient.addColorStop(1, '#d4dfec')
  } else {
    gradient.addColorStop(0, '#18202b')
    gradient.addColorStop(0.55, '#0d1219')
    gradient.addColorStop(1, '#070a0f')
  }
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, view, view)

  if (mode === 'light') return
  const ambient = ctx.createRadialGradient(view / 2, view / 2, BALL_R * 0.6, view / 2, view / 2, view * 0.62)
  ambient.addColorStop(0, 'rgba(74, 126, 190, 0.14)')
  ambient.addColorStop(1, 'rgba(74, 126, 190, 0)')
  ctx.fillStyle = ambient
  ctx.fillRect(0, 0, view, view)
}


// ------------------------------------------------------------------ 轨道 / 卫星

function strokeRing(ctx, orbit, center, half, alphaScale, visibility = 1) {
  if (visibility <= 0.01) return
  const steps = 96
  ctx.beginPath()
  for (let i = 0; i <= steps; i += 1) {
    const ratio = i / steps
    const theta = half === 'full'
      ? ratio * TAU
      : half === 'back' ? Math.PI + ratio * Math.PI : ratio * Math.PI
    const point = orbitPoint(orbit, theta, center)
    if (i === 0) ctx.moveTo(point.x, point.y)
    else ctx.lineTo(point.x, point.y)
  }
  ctx.strokeStyle = rgba(orbit.color, 0.2 * alphaScale * visibility)
  ctx.lineWidth = 0.6
  ctx.stroke()
}

function drawGlowDot(ctx, x, y, radius, color, glow, alpha) {
  if (radius <= 0.05 || alpha <= 0.01) return
  const haloRadius = radius * 5
  const halo = ctx.createRadialGradient(x, y, 0, x, y, haloRadius)
  halo.addColorStop(0, rgba(glow, alpha * 0.55))
  halo.addColorStop(0.3, rgba(glow, alpha * 0.18))
  halo.addColorStop(1, rgba(glow, 0))
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(x, y, haloRadius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba(color, alpha)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()

  ctx.fillStyle = rgba('#ffffff', alpha * 0.74)
  ctx.beginPath()
  ctx.arc(x - radius * 0.2, y - radius * 0.22, radius * 0.4, 0, TAU)
  ctx.fill()
}

function drawTrail(ctx, orbit, center, theta, dotRadius, alpha, trailLength, samples) {
  let prev = orbitPoint(orbit, theta, center)
  for (let k = 1; k <= samples; k += 1) {
    const ratio = k / samples
    const sampleTheta = theta - orbit.dir * trailLength * ratio
    const point = orbitPoint(orbit, sampleTheta, center)
    if (prev.hidden && point.hidden) {
      prev = point
      continue
    }
    if (point.hidden) {
      prev = point
      continue
    }
    const taper = (1 - ratio) ** 1.7
    ctx.beginPath()
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(point.x, point.y)
    ctx.strokeStyle = rgba(orbit.color, alpha * taper * 0.55)
    ctx.lineWidth = Math.max(0.25, dotRadius * 1.15 * (0.25 + taper * 0.75) * point.p)
    ctx.lineCap = 'round'
    ctx.stroke()
    if (k % 3 === 0) {
      drawGlowDot(
        ctx, point.x, point.y,
        dotRadius * 0.34 * taper * point.p,
        orbit.color, orbit.glow, alpha * taper * 0.55 * point.depth,
      )
    }
    prev = point
  }
}

function drawOrbit(ctx, orbit, center, time, options) {
  const pulse = options.pulse ?? 1
  const shimmer = options.shimmer
  const visibility = options.visibility ?? 1
  if (visibility <= 0.01) return
  const dots = orbit.dots

  // 拖尾在卫星之前画，保证卫星本体亮在尾端。
  for (let index = 0; index < dots.length; index += 1) {
    const theta = (orbit.dots[index] + orbit.dir * (time / orbit.period)) * TAU
    drawTrail(ctx, orbit, center, theta, orbit.dotR * pulse, orbit.alpha * visibility, orbit.trail, Math.max(10, Math.round(orbit.trail * 26)))
  }

  for (let index = 0; index < dots.length; index += 1) {
    const theta = (orbit.dots[index] + orbit.dir * (time / orbit.period)) * TAU
    const point = orbitPoint(orbit, theta, center)
    if (point.hidden) continue
    const twinkle = shimmer === undefined
      ? 1
      : 1 + shimmer.amp * Math.sin(time * TAU / shimmer.period + index * 1.73)
    const radius = orbit.dotR * pulse * twinkle * (0.7 + point.depth * 0.5) * point.p * (0.55 + visibility * 0.45)
    const alpha = orbit.alpha * visibility * twinkle * (0.42 + point.depth * 0.58)
    drawGlowDot(ctx, point.x, point.y, radius, orbit.color, orbit.glow, alpha)
  }
}

function paintBack(canvas, scheme, limit, time, background, visibilities) {
  const ctx = canvas.getContext('2d')
  const scale = canvas.width / scheme.window
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, scheme.window, scheme.window)
  drawBackdrop(ctx, scheme.window, background)

  const center = scheme.window / 2
  if (scheme.pulse !== null) {
    const beat = (Math.sin(time * TAU / scheme.pulse.period - Math.PI / 2) + 1) / 2
    const halo = ctx.createRadialGradient(center, center, BALL_R * 0.82, center, center, BALL_R * 1.28)
    halo.addColorStop(0, `rgba(255, 174, 92, ${(0.1 + beat * 0.14).toFixed(3)})`)
    halo.addColorStop(1, 'rgba(255, 174, 92, 0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(center, center, BALL_R * 1.28, 0, TAU)
    ctx.fill()
  }

  const orbits = scheme.orbits.slice(0, limit)
  for (let index = 0; index < orbits.length; index += 1) {
    strokeRing(ctx, orbits[index], center, 'back', 0.55, visibilities?.[index] ?? 1)
  }
}

function paintFront(canvas, scheme, limit, time, visibilities) {
  const ctx = canvas.getContext('2d')
  const scale = canvas.width / scheme.window
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, scheme.window, scheme.window)
  const center = scheme.window / 2

  const orbits = scheme.orbits.slice(0, limit)
  if (scheme.reference) {
    for (let index = 0; index < orbits.length; index += 1) {
      strokeRing(ctx, orbits[index], center, 'full', 1, visibilities?.[index] ?? 1)
    }
  } else {
    for (let index = 0; index < orbits.length; index += 1) {
      strokeRing(ctx, orbits[index], center, 'front', 1, visibilities?.[index] ?? 1)
    }
  }

  const pulseScale = scheme.pulse === null
    ? 1
    : 1 + scheme.pulse.amp * Math.sin(time * TAU / scheme.pulse.period - Math.PI / 2)

  for (let index = 0; index < orbits.length; index += 1) {
    drawOrbit(ctx, orbits[index], center, time, {
      pulse: pulseScale,
      shimmer: scheme.shimmer,
      visibility: visibilities?.[index] ?? 1,
    })
  }
}

// ------------------------------------------------------------------ 页面

function createStage(scheme, displaySize, showZoom) {
  const stage = document.createElement('div')
  stage.className = 'stage'
  stage.style.width = `${displaySize}px`
  stage.style.height = `${displaySize}px`
  stage.setAttribute('role', 'img')
  stage.setAttribute('aria-label', `${scheme.name} 动效预览`)

  const inner = document.createElement('div')
  inner.className = 'stage-inner'
  inner.style.width = `${scheme.window}px`
  inner.style.height = `${scheme.window}px`
  const scale = displaySize / scheme.window
  inner.style.transform = `scale(${scale})`

  const back = document.createElement('canvas')
  back.className = 'layer layer-back'
  back.width = scheme.window * 4
  back.height = scheme.window * 4
  back.setAttribute('aria-hidden', 'true')

  const orb = document.createElement('div')
  orb.className = 'orb'
  orb.setAttribute('aria-hidden', 'true')
  orb.innerHTML = `
    <span class="dshcn-orb-surface">
      <span class="dshcn-core"></span>
      <span class="dshcn-rim"></span>
    </span>
  `

  const front = document.createElement('canvas')
  front.className = 'layer layer-front'
  front.width = scheme.window * 4
  front.height = scheme.window * 4
  front.setAttribute('aria-hidden', 'true')

  inner.append(back, orb, front)
  stage.appendChild(inner)

  if (showZoom) {
    const zoom = document.createElement('span')
    zoom.className = 'zoom'
    zoom.textContent = `${scale.toFixed(2)}×`
    stage.appendChild(zoom)
  }

  return { stage, back, front }
}

function createCard(scheme) {
  const article = document.createElement('article')
  article.className = `card${scheme.reference ? ' is-reference' : ''}`
  article.dataset.scheme = scheme.id

  const head = document.createElement('div')
  head.className = 'card-head'
  head.innerHTML = `
    <span class="letter">${scheme.letter}</span>
    <div class="titles"><h2>${scheme.name}</h2><p>${scheme.sub}</p></div>
    <span class="window">${scheme.window}px 窗</span>
  `

  const { stage, back, front } = createStage(scheme, 304, true)
  const count = scheme.countMode ? scheme.count : scheme.orbits.length

  let control = null
  let caption = null
  if (scheme.countMode) {
    control = document.createElement('div')
    control.className = 'count-switch'
    control.setAttribute('role', 'group')
    control.setAttribute('aria-label', 'running 任务数')
    control.innerHTML = `<span class="count-switch-label">running</span>${[1, 2, 3, 4, 5]
      .map(n => `<button type="button" data-count="${n}">${n}</button>`)
      .join('')}`

    caption = document.createElement('div')
    caption.className = 'count-caption'
  }

  const desc = document.createElement('p')
  desc.className = 'desc'
  desc.textContent = scheme.desc

  const metrics = document.createElement('ul')
  metrics.className = 'metrics'
  const metricNodes = []
  for (const metric of scheme.metrics) {
    const item = document.createElement('li')
    item.textContent = metric
    metrics.appendChild(item)
    metricNodes.push(item)
  }

  const foot = document.createElement('div')
  foot.className = 'card-foot'
  foot.innerHTML = `<span class="tech">${scheme.tech}</span><span class="cost">${scheme.cost}</span>`

  article.append(head, stage)
  if (control !== null && caption !== null) article.append(control, caption)
  article.append(desc, metrics, foot)

  const card = {
    scheme,
    article,
    stage,
    back,
    front,
    count,
    from: count,
    changedAt: -1e9,
    control,
    caption,
    metricNodes,
  }

  if (control !== null) {
    control.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest('button[data-count]') : null
      if (button === null) return
      setCount(scheme.id, Number(button.dataset.count))
    })
  }

  return card
}

const cards = []
let playing = true
let background = 'dark'
let clock = 0
let lastFrame = 0

const grid = document.getElementById('grid')
for (const scheme of ALL) {
  const card = createCard(scheme)
  grid.appendChild(card.article)
  cards.push(card)
}

function syncCountUi(card) {
  if (!card.scheme.countMode) return
  if (card.caption !== null) {
    card.caption.textContent = `${card.count} 个 running 任务 · ${card.count} 条独立轨道`
  }
  if (card.metricNodes.length > 0) {
    card.metricNodes[0].textContent = `${card.count} 颗点 · ${card.count} 条独立轨道`
  }
  if (card.control !== null) {
    for (const button of card.control.querySelectorAll('button[data-count]')) {
      const active = Number(button.dataset.count) === card.count
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', String(active))
    }
  }
}

function setCount(id, count, immediate = false) {
  const card = cards.find(item => item.scheme.id === id)
  if (card === undefined || !card.scheme.countMode) return
  const next = Math.max(1, Math.min(card.scheme.orbits.length, Math.round(count)))
  if (next === card.count) {
    if (immediate) {
      card.from = next
      card.changedAt = -1e9
      paintAll(clock)
    }
    return
  }
  const animate = immediate === false && playing === true
  card.from = animate ? card.count : next
  card.count = next
  card.changedAt = animate ? clock : -1e9
  syncCountUi(card)
  paintAll(clock)
}

// F 的密度对照：1 / 2 / 3 / 5 个 running 任务并排，便于看疏密。
const densityCards = []
const densityGrid = document.getElementById('density-grid')
const fScheme = SCHEMES.find(scheme => scheme.id === 'f')
if (densityGrid !== null && fScheme !== undefined) {
  for (const count of [1, 2, 3, 5]) {
    const item = document.createElement('div')
    item.className = 'density-item'
    const { stage, back, front } = createStage(fScheme, 250, false)
    const label = document.createElement('div')
    label.className = 'density-label'
    label.textContent = `${count} 个任务 · ${count} 条轨道`
    item.append(stage, label)
    densityGrid.appendChild(item)
    densityCards.push({ scheme: fScheme, count, back, front })
  }
}

function paintCard(card, time) {
  if (!card.scheme.countMode) {
    const limit = card.scheme.orbits.length
    paintBack(card.back, card.scheme, limit, time, background, null)
    paintFront(card.front, card.scheme, limit, time, null)
    return
  }

  const target = card.count
  const from = card.from
  const progress = from === target ? 1 : Math.min(1, Math.max(0, (time - card.changedAt) / 0.42))
  const limit = Math.max(from, target)
  const minCount = Math.min(from, target)
  const visibilities = []
  for (let index = 0; index < limit; index += 1) {
    if (index < minCount) visibilities[index] = 1
    else if (target > from) visibilities[index] = progress
    else visibilities[index] = 1 - progress
  }

  paintBack(card.back, card.scheme, limit, time, background, visibilities)
  paintFront(card.front, card.scheme, limit, time, visibilities)

  if (progress >= 1) card.from = target
}

function paintAll(time) {
  for (const card of cards) paintCard(card, time)
  for (const item of densityCards) {
    paintBack(item.back, item.scheme, item.count, time, background, null)
    paintFront(item.front, item.scheme, item.count, time, null)
  }
}

function frame(now) {
  if (lastFrame === 0) lastFrame = now
  const delta = Math.min(0.05, (now - lastFrame) / 1000)
  lastFrame = now
  if (playing) clock += delta
  paintAll(clock)
  requestAnimationFrame(frame)
}

function setPlaying(next) {
  playing = next
  const button = document.querySelector('[data-action="play"]')
  if (button !== null) {
    button.textContent = playing ? '暂停' : '播放'
    button.dataset.state = playing ? 'playing' : 'paused'
  }
}

function setBackground(next) {
  background = next
  document.documentElement.dataset.background = next
  const button = document.querySelector('[data-action="background"]')
  if (button !== null) button.textContent = next === 'dark' ? '深空背景' : next === 'light' ? '浅色背景' : '透明'
}

document.querySelector('[data-action="play"]').addEventListener('click', () => { setPlaying(!playing) })
document.querySelector('[data-action="background"]').addEventListener('click', () => {
  setBackground(background === 'dark' ? 'light' : background === 'light' ? 'transparent' : 'dark')
})

window.__orbPreview = {
  schemes: ALL.map(scheme => ({
    id: scheme.id,
    name: scheme.name,
    window: scheme.window,
    primaryPeriod: scheme.orbits[0].period,
    count: scheme.countMode ? scheme.count : scheme.orbits.length,
    countMode: scheme.countMode === true,
  })),
  setTime(value) { clock = value; paintAll(clock) },
  getTime() { return clock },
  setCount,
  setPlaying,
  setBackground,
  paintAll,
  stageRect(id) {
    const card = cards.find(item => item.scheme.id === id)
    if (card === undefined) throw new Error(`unknown scheme: ${id}`)
    const rect = card.stage.getBoundingClientRect()
    return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height }
  },
  densityRect() {
    const node = document.getElementById('density')
    if (node === null) throw new Error('density section missing')
    const rect = node.getBoundingClientRect()
    return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height }
  },
}

const params = new URLSearchParams(location.search)
for (const card of cards) syncCountUi(card)

if (params.get('capture') === '1') {
  document.documentElement.dataset.capture = '1'
  setPlaying(false)
  clock = Number(params.get('time') ?? '2.4')
  paintAll(clock)
} else {
  setPlaying(true)
  requestAnimationFrame(frame)
}
