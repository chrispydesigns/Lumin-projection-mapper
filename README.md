# Lumen

Phone-first projection mapping. Photograph the front of a house from where the projector sits, turn the windows and walls into polygons, and throw light that is built from those shapes.

Lumen runs in the mobile browser, installs as a PWA, and saves projects on the phone. The same site works on a desktop browser when you have a second display.

## Run it

```bash
npm install
npm run dev
```

Open the URL Next prints (port 3000 by default). For a static build you can host anywhere:

```bash
npm run build
npx serve out
```

`npm test` checks the homography, the facade detector, and the themed shows.

## In the car

Park facing the facade. Set the projector on something that will not roll — a milk crate, a folded blanket on the dash, a tripod in the footwell. Aim it as square to the house as the driveway allows. Turn brightness up, turn dynamic contrast and eco mode off, and leave the projector’s own keystone near zero. Lumen does the warp, and optical keystone throws away pixels.

A Galaxy A15 has USB-C 2.0 and does not output video. A passive USB-C to HDMI adapter stays black on that phone. Use one of these instead:

- Samsung Smart View (Miracast) to a Miracast receiver or a projector that has it built in.
- A Chromecast, Fire TV Stick, or similar HDMI stick in the projector, then cast the browser tab. If Chrome offers a second display, Lumen can keep the phone as the controller and the projector as the picture.
- A laptop in the car, HDMI into the projector, with Lumen open on the laptop. The phone can still be the controller if you open the same project there, but the simple path is one browser on the machine that feeds the projector.

When the phone screen itself is mirrored, **Show on this screen** is the image the house sees. Hide the UI, and tap the picture to bring back **End show**. Plug the phone in if you can. Turn off battery saver so the browser does not throttle WebGL. Lock rotation before you align, or align again after you rotate.

Shoot the house photo from the projector’s point of view, at night, with the porch light off if you can. Mapping is easier when the glass is darker than the siding.

## The five steps

1. **Capture.** Take a photo, upload one, or open the sample house.
2. **Map.** Detect surfaces, or tap a window to grow a mask. Drag corners. Add a box or a free polygon. Undo is on this step.
3. **Content.** Assign a look per surface, or tap **Auto-design** and pick Halloween, Christmas, Party, or 4th of July. That builds a playlist from the polygons you already drew.
4. **Align.** Drag the four amber corners until the outlines sit on the real house. Nudge, scale, and rotate move every surface together. **Quick realign** is the same four corners and nothing else — masks, media, and the playlist stay put. Save a preset after it looks right. Mesh tweak is for a bow the four corners cannot fix.
5. **Show.** Play the playlist, loop it, or let the mic push the brightness. Fullscreen hides the chrome and asks the phone to stay awake.

Camera-assisted align projects four colored dots and asks for a photo of them. That only works when the projector is a second display, so the phone camera is free. If the phone is mirroring, drag the corners.

## Light that comes from the mapping

These looks are drawn from the polygon and its label, not from a picture clipped to the mask:

- **Edge chase** and **running lights** walk the actual outline, so a window, a door, and a roofline each get their own path.
- **Window sequence** turns glass on in order, left to right and top to bottom, and each window flickers on its own clock.
- **Brick**, **panels**, **cracks**, **crumble**, **melt**, and **blueprint** are computed in the photo’s coordinates, then the calibration homography bends them onto the projector. The pattern stays stuck to the wall when you re-align.
- **Pop out** extrudes a dark side off the polygon and shifts the face, using the edges you edited.

Auto-design writes three scenes for the theme and does not move any vertex. Quick realign still only changes the calibration.

The first visit also downloads an optional segmentation model (SegFormer, in the browser) the first time you tap **AI segment**. After that it is cached. **Detect** and **Tap mask** do not need it, which is what you want if the car has no signal.

## Projects

Everything is saved in IndexedDB on the device. Export writes a `.lumen.zip`. Import reads it back. Install Lumen from the browser menu (Add to Home screen) so it opens fullscreen and the app shell is available offline after the first load.

## GitHub Pages

The site is a static export (`output: 'export'`). A project site is served at `https://<user>.github.io/<repository>/`, so production builds set `NEXT_PUBLIC_BASE_PATH` to `/<repository>`. That prefix is applied to Next assets, the sample photo, the projector output page, the web manifest (`start_url`, `scope`, icons), and the service worker. The optional segmentation model is loaded from a CDN, not from the site root. Local `npm run dev` and `npm run build` leave the prefix empty.

`.github/workflows/pages.yml` builds on every push to `main` and deploys the `out` folder with GitHub Actions. Pages has to be set to “GitHub Actions” on a public repository. This environment has no GitHub login (`gh` is not authenticated, and no `GH_TOKEN` is set), so the repository and the Pages site were not created from here.

## Develop

Next.js, React, TypeScript, Tailwind. The picture is a WebGL canvas capped around 1280px on the long side so a mid-range phone can hold the frame rate. There is no account and no server.
