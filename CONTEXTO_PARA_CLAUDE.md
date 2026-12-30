# SUBURB CITY — Contexto Maestro para Colaboración con Claude

## Resumen del Proyecto
- **Nombre:** `SUBURB CITY`
- **Ambientación:** Intersección real de **Calle 20 y Calle Chambers**, Suburbio de Guayaquil, Ecuador.
- **Público objetivo:** Niños y niñas del barrio (estética táctica contemporánea estilo Free Fire, 100% libre de violencia gráfica/gore, apta para niños, misiones educativas y trabajo en equipo).
- **Plataforma Fase 1:** Web 3D Online Ultra-Ligera para **celulares Android económicos en orientación HORIZONTAL (landscape)** y **PC**.
- **Plataforma Futura (Fase 4):** App Android/iOS (Capacitor o migración a Unity 6 LTS + URP) + modelos detallados en Blender 5.3.

---

## Rutas, URLs y Despliegue
- **Carpeta local en PC Windows:** `C:\Users\LuisFer\.gemini\antigravity\scratch\suburb-city`
- **URL pública en vivo (Netlify):** https://suburb-city-gye.netlify.app
- **Netlify Team:** `plan-yplano`
- **Netlify Project / Site ID:** `42ec46cf-9425-4f41-a367-5daed39b31d8`
- **Comandos locales:**
  - `npm install` — instalar dependencias (`three`, `ws`, `vite`, `typescript`)
  - `npm run dev` — servidor de desarrollo Vite (puerto `5173`, accesible en red Wi-Fi con `--host`)
  - `npm run server` — servidor multijugador WebSockets (`server/index.mjs`, puerto `8080`, hasta 50 jugadores/sala)
  - `npm run build` — verificación TypeScript (`tsc --noEmit`) + compilación Vite a `dist/`

---

## Presupuesto Técnico (Reglas Estrictas)
- **Peso actual compilado:** ~**151 KB gzipped** (`0.15 MB`). Mantener siempre `< 250 KB` gzipped.
- **Cero motores de física pesados** (colisiones AABB rápidas en `BoxCollider[]`).
- **Cero allocaciones `new THREE.Vector3()` dentro del loop de render por frame** (pre-alocar vectores para 60 FPS en celulares Android gama baja).
- **Orientación principal:** Teléfono en **HORIZONTAL (landscape)** con multi-touch independiente (`touch.identifier`). Mantener controles de PC funcionando sin bloqueos.

---

## Mapa de Archivos del Código Fuente
- `index.html`: Lobby con creador de personaje 3D, HUD estilo Free Fire, controles táctiles horizontales y aviso de rotación horizontal.
- `src/style.css`: Estilos responsivos para móvil horizontal y escritorio.
- `src/types/game.ts`: Tipos compartidos (`CharacterAppearance`, `BoxCollider`, `LootItem`, `PlayerInventory`, `SafeZoneState`, `MissionState`, `RemotePlayerState`).
- `src/config/constants.ts`: Presets de camisetas del barrio (incluyendo opciones de chicos y chicas), peinados, lentes, estaturas/complexiones, colores de piel/pantalón/zapatos y mochilas.
- `src/engine/AvatarBuilder.ts`: Generador 3D low-poly de avatares personalizables + animaciones procedurales suavizadas con `THREE.MathUtils.damp` (stand, sprint lean, crouch, prone, freefall, parachute, aim/shoot, landing compression).
- `src/engine/SuburbMapBuilder.ts`: Mapa low-poly de **La 20 y Chambers** (letreros de calle, casas de 1–2 pisos con zinc, escaleras metálicas exteriores, tanques de agua azules, aires acondicionados, tiendas de esquina, postes y cables, vehículos estacionados, cancha del barrio).
- `src/engine/PlayerController.ts`: Física y movimiento 3ra persona estilo Free Fire (aceleración/inercia suave, 3 posturas, salto con coyote time, caída libre → paracaídas automático a 16 m, cámara 360° con colisión contra paredes `BoxCollider[]`, FOV dinámico 65°/72°/44° ADS, retroceso suave y modo Dron).
- `src/engine/LootSystem.ts`: Spawn, brillo y recolección de marcadoras/rifles, municiones, botiquines, chalecos y mochilas (Nv.1–Nv.3).
- `src/engine/MissionSafeZone.ts`: Zona segura dinámica estilo Free Fire + misiones guiadas de 4 fases + objetivos tácticos.
- `src/engine/GameEngine.ts`: Orquestador Three.js, disparos con proyectiles luminosos/chispas/WebAudio, sincronización de jugadores remotos y presets de calidad móvil.
- `src/ui/LobbyUI.ts`: Creador de personaje interactivo con preview 3D giratorio y guardado en `localStorage`.
- `src/ui/TouchControls.ts`: Controles multi-touch estilo Free Fire (joystick flotante, Auto-Sprint Lock, botón disparo derecho con **Drag-to-Aim**, disparo izquierdo secundario, Mira ADS, Saltar/Agachar/Tierra, pantalla completa horizontal) + soporte completo PC.
- `src/ui/HudUI.ts` y `src/ui/MinimapUI.ts`: HUD de partida y minimapa 2D en tiempo real de La 20 y Chambers.
- `src/net/MultiplayerClient.ts` y `server/index.mjs`: Cliente y servidor WebSocket por código de sala (`BARRIO-20`, hasta 50 jugadores).

---

## Próximas Mejoras Recomendadas (Roadmap)
1. **Multijugador Online directo por internet** desde `suburb-city-gye.netlify.app` (usando Netlify Functions + Netlify Blobs o servidor WebSocket en Render/Fly.io con `VITE_WS_URL`).
2. **Vehículos conducibles** (camionetas, taxis y motocicletas ligeras por la 20 y Chambers).
3. **Bots de entrenamiento / objetivos móviles** en el barrio para practicar puntería en modo Solo o Equipo.
4. **Dron educativo con misiones de IA** (preguntas/retos sobre el barrio y Guayaquil).
5. **Empaquetado móvil** (Capacitor APK / PWA instalable) y luego mejora de modelos 3D en Blender 5.3.
