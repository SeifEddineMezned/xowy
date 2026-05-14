const sharp = require('sharp');
const pngToIco = require('png-to-ico').default;
const fs = require('fs');

async function convert() {
  try {
    // 1. Convert WebP to PNG
    await sharp('preview (2).webp')
      .resize(256, 256)
      .png()
      .toFile('icon.png');
    
    // 2. Convert PNG to ICO
    const buf = await pngToIco('icon.png');
    fs.writeFileSync('icon.ico', buf);
    
    console.log('Successfully created icon.ico');
  } catch (err) {
    console.error('Error during conversion:', err);
  }
}

convert();
