// Adapted from NVlabs/nanolize nano-code2video Three.js contract (Apache-2.0),
// commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
// Modified 2026-12-28 for AI-E: same initFilm/draw(t) contract, local capture.
import * as THREE from 'three'
window.initFilm = async (W, H) => {
  const renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true})
  renderer.setSize(W, H, false)
  document.body.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 100)
  camera.position.set(0, 0, 4)
  scene.add(new THREE.AmbientLight(0xffffff, 1))
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({color: 0x66ccff}))
  scene.add(mesh)
  const gl = renderer.getContext()
  return {gl, draw(t) { mesh.rotation.y = t; renderer.render(scene, camera) }}
}
