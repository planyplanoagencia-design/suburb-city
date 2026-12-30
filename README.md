# SUBURB CITY — La 20 y Chambers (Web Online Ultra-Ligero → App Móvil)

Videojuego 3D en tercera persona ambientado entre **la Calle 20 y la Calle Chambers** en el **Suburbio de Guayaquil, Ecuador**, diseñado con la estructura de juego estilo **Free Fire** (creación de personaje, caída en paracaídas, recolección de suministros/municiones, botiquines, chaleco, mochila, zona segura que se cierra, misiones tácticas, dron educativo y modo **Solo o Equipo**).

Pensado primero para **jugarse online desde el navegador en celulares Android básicos del barrio** (peso mínimo, cero instalación) y luego empaquetarse como **App Android/iOS** y mejorar el renderizado 3D.

---

## Características de esta Fase 1

- **Ultra-ligero para celulares del barrio:** Geometría low-poly modular y texturas procedurales (sin descargas pesadas de 40+ MB).
- **Creador de personaje en vivo (3D):** Cada niño escribe su **nombre** y personaliza camiseta del barrio, peinado/gorra, tono de piel, short/pantalón, zapatos y mochila con dron. Se guarda automáticamente en el navegador.
- **Modos Solo y Equipo (Escuadra):** Salas por código (ej. `BARRIO-20`), capacidad arquitectónica de hasta **50 jugadores por sala** vía WebSockets ligeros.
- **Mapa del Suburbio (La 20 y Chambers):** Intersección con letreros `CALLE 20` y `CHAMBERS`, casas de 1 y 2 pisos con techos de zinc, escaleras metálicas exteriores, tanques de agua azules, tiendas de esquina (`TIENDA LA 20`, `PANADERÍA`, `BAZAR CHAMBERS`, `FERRETERÍA`), postes con cables, taxis amarillos, camionetas y cancha del barrio.
- **Estructura estilo Free Fire + Misiones:**
  1. Caída en paracaídas con control de dirección.
  2. Recolección de **Marcadora táctica**, **Municiones**, **Chaleco**, **Botiquines** y **Mochila** (Nv.1 → Nv.3).
  3. **Zona Segura dinámica** visible en el minimapa y como muro 3D.
  4. **Misiones guiadas** + **Modo Dron de Reconocimiento** sobre la 20 y Chambers.
- **Controles Duales:** Controles táctiles automáticos para celulares (joystick virtual + giro de cámara deslizando + botones) y soporte completo de PC.

---

## Requisitos

- **Node.js 18+** (ya verificado en tu equipo: `v22.23.5`) y **npm**.

---

## Instalación y Cómo Jugar

### 1. Instalar dependencias (solo la primera vez)
```powershell
cd C:\Users\LuisFer\.gemini\antigravity\scratch\suburb-city
npm install
```

### 2. Iniciar el servidor multijugador online (Terminal 1)
```powershell
npm run server
```
Al arrancar te mostrará la IP de tu Wi-Fi local (ej. `ws://192.168.1.15:8080`).

### 3. Iniciar el juego web (Terminal 2)
```powershell
npm run dev
```
- En tu **PC**: abre `http://localhost:5173`.
- En los **celulares de los niños del barrio** (conectados al mismo Wi-Fi): abre `http://TU-IP-LOCAL:5173` en Chrome (por ejemplo `http://192.168.1.15:5173`).
- Todos ponen su nombre, crean su personaje, dejan el mismo código de sala (`BARRIO-20`) en modo **EQUIPO** y presionan **LANZARSE EN PARACAÍDAS**.

> **Nota:** Si abres solo `npm run dev` sin iniciar `npm run server`, el juego funciona igual en **Modo Local** para probar todas las misiones al instante.

---

## Controles

| Acción | Celular (Táctil) | PC (Teclado / Mouse) |
| :--- | :--- | :--- |
| Moverse / Planear en paracaídas | Joystick izquierdo | `W A S D` o Flechas |
| Girar cámara 3ra persona | Deslizar lado derecho | Clic en pantalla + Mouse |
| Correr | Botón `CORRER` | `Shift` |
| Saltar / Frenar paracaídas | Botón `SALTAR` | `Espacio` |
| Agacharse | Botón `AGACHAR` | `C` |
| Recoger munición / loot | Botón `RECOGER` | `E` |
| Accionar marcadora | Botón `MARCAR` | Clic izquierdo |
| Recargar | Botón `RECARGAR` | `R` |
| Usar botiquín | Botón verde `+` | `H` |
| Volar Dron educativo | Botón `DRON` | `Q` |

---

## Estructura del Proyecto

```text
suburb-city/
├── index.html                   # Entrada web móvil (sin zoom accidental)
├── server/
│   └── index.mjs                # Servidor multijugador WebSockets (salas hasta 50 jugadores)
└── src/
    ├── main.ts                  # Ciclo de vida principal
    ├── style.css                # Interfaz responsiva móvil + PC
    ├── types/game.ts            # Contratos de datos compartidos
    ├── config/constants.ts      # Camisetas del barrio, skins y constantes
    ├── engine/
    │   ├── AvatarBuilder.ts     # Generador 3D low-poly personalizable
    │   ├── SuburbMapBuilder.ts  # Mapa 3D ligero de La 20 y Chambers + colisiones
    │   ├── PlayerController.ts  # 3ra persona, paracaídas, cámara y dron
    │   ├── LootSystem.ts        # Municiones, marcadoras, chalecos, botiquines y mochilas
    │   ├── MissionSafeZone.ts   # Zona segura dinámica y misiones del barrio
    │   └── GameEngine.ts        # Motor principal Three.js optimizado para móviles
    ├── net/
    │   └── MultiplayerClient.ts # Cliente WebSocket ligero (~15 Hz)
    └── ui/
        ├── LobbyUI.ts           # Creador de personaje con vista 3D interactiva
        ├── HudUI.ts             # HUD estilo Free Fire
        ├── MinimapUI.ts         # Minimapa en tiempo real de La 20 y Chambers
        └── TouchControls.ts     # Joystick táctil + teclado/mouse
```

---

## Hoja de Ruta hacia la App Móvil y Gráficos Mejorados

1. **Fase 1 (Lista):** Prototipo web online jugable en La 20 y Chambers con creador de personaje, paracaídas, loot, misiones, dron y multijugador por salas.
2. **Fase 2 (Publicación Online Abierta):** Subir el frontend a **Netlify** y el servidor WebSocket a un host gratuito/económico (Render / Railway / Fly.io) configurando `VITE_WS_URL` para jugar con datos móviles desde cualquier casa del barrio.
3. **Fase 3 (Vehículos + Combate/Misiones Avanzadas + IA Educativa):** Conducción de motos, camionetas y autos, más misiones cooperativas en equipo y asistente educativo con IA.
4. **Fase 4 (App Android/iOS + Renderizado Mejorado):** Empaquetar como APK con **Capacitor** (o migrar la lógica validada a **Unity 6 LTS + URP**) e incorporar modelos 3D detallados hechos en **Blender 5.3**.
