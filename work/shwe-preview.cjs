const fs = require('node:fs')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const html = fs.readFileSync('outputs/SHWE.html', 'utf8')
const frame = html.match(/@media\(min-width:450px\)\s*\{\s*body\{([^}]+)\}/)?.[1] || ''
assert.match(frame, /;width:378px;height:840px;/)
assert.ok(frame.includes('translate(-50%,-50%) scale(var(--phoneScale,1))'))
assert.ok(html.includes('container:phone / size'))
const fit = html.match(/function fitAndroidPreview\(\)\{[^}]+\}/)?.[0]
assert.ok(fit)
for (const [innerWidth, innerHeight] of [[1536,663],[1920,1080],[450,900],[1280,520]]) {
  let scale
  const style = { setProperty(key,value) { if (key === '--phoneScale') scale = Number(value) } }
  vm.runInNewContext(fit + '\nfitAndroidPreview()', {
    innerWidth, innerHeight, document: {documentElement:{style}}
  }, {timeout:500})
  assert.equal(scale, Math.min(1,(innerWidth-28)/(378+18),(innerHeight-20)/(840+18)))
}
// The app already draws the phone frame. A second wrapper would shrink the viewport.
fs.writeFileSync('outputs/SHWE-Android.html', html)
console.log('SHWE 378 x 840 portrait preview verified at four window sizes')
