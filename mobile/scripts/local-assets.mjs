import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';

const { demoRestaurants } = await tsImport('../../packages/shared/src/demo-catalog.ts', import.meta.url);
const pexels = (id, width = 720) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${width}`;

async function download(cacheFile, url) {
  try {
    return await readFile(cacheFile);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Media request returned ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(cacheFile, bytes);
  return bytes;
}

async function packagePhotos(site, cache) {
  const photos = demoRestaurants.flatMap(restaurant => [restaurant.cover, ...restaurant.dishes.map(dish => dish.photo)]);
  const photoIds = new Set(photos.filter(photo => typeof photo === 'number'));
  const directory = join(site, 'images', 'catalog');
  await mkdir(directory, { recursive: true });
  const tasks = [...photoIds].map(async id => {
    const filename = `${id}.jpg`;
    if (id === 1624487) {
      await copyFile(join(site, 'images', 'uzbite', 'plov.jpg'), join(directory, filename));
      return true;
    }
    try {
      const photo = await download(join(cache, filename), pexels(id))
        .catch(() => download(join(cache, filename), id === 2135 ? pexels(33848994) : pexels(id, 1200)));
      if (photo[0] !== 255 || photo[1] !== 216) throw new Error('Image is not a JPEG');
      await writeFile(join(directory, filename), photo);
      return true;
    } catch {
      await copyFile(join(site, 'images', 'uzbite', 'plov-samsa.jpg'), join(directory, filename));
      return false;
    }
  });
  const downloaded = (await Promise.all(tasks)).filter(Boolean).length;
  console.log(`Catalog photos bundled: ${downloaded}/${photoIds.size}.`);
  if (downloaded < photoIds.size) console.warn('Unavailable photos use the bundled UzBite image.');
}

async function packageFont(site, cache) {
  const fonts = join(site, 'fonts');
  await mkdir(fonts, { recursive: true });
  const source = 'https://raw.githubusercontent.com/google/fonts/main/ofl/manrope';
  try {
    const [font, license] = await Promise.all([
      download(join(cache, 'Manrope.ttf'), `${source}/Manrope%5Bwght%5D.ttf`),
      download(join(cache, 'manrope-OFL.txt'), `${source}/OFL.txt`),
    ]);
    await Promise.all([writeFile(join(fonts, 'Manrope.ttf'), font), writeFile(join(fonts, 'OFL.txt'), license)]);
    return '@font-face{font-family:Manrope;font-style:normal;font-weight:200 800;font-display:swap;src:url(/fonts/Manrope.ttf) format("truetype")}';
  } catch {
    console.warn('Manrope could not be packaged. The app uses the system font.');
    return '';
  }
}

export async function prepareLocalAssets(site, cache) {
  await mkdir(cache, { recursive: true });
  const [, fontImport] = await Promise.all([packagePhotos(site, cache), packageFont(site, cache)]);
  const assets = join(site, 'assets');
  const stylesheets = (await readdir(assets)).filter(file => file.endsWith('.css'));
  for (const file of stylesheets) {
    const path = join(assets, file);
    const css = await readFile(path, 'utf8');
    const updated = css.replace(/@import\s*(?:url\()?["']https:\/\/fonts\.googleapis\.com\/css2\?[^"']+["']\)?\s*;/, fontImport);
    if (css !== updated) await writeFile(path, updated);
  }
}
