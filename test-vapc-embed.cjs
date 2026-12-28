const fs = require('fs');

function readUInt32BE(arr, offset) {
  return (arr[offset] << 24) | (arr[offset + 1] << 16) | (arr[offset + 2] << 8) | arr[offset + 3];
}

function embedVAPCConfig(originalBuffer, configJson) {
  const configString = JSON.stringify(configJson);
  const configBytes = new TextEncoder().encode(configString);
  const vapcBoxSize = 8 + configBytes.length;
  const vapcBoxBuffer = new ArrayBuffer(vapcBoxSize);
  const vapcView = new DataView(vapcBoxBuffer);
  vapcView.setUint32(0, vapcBoxSize, false);
  vapcView.setUint8(4, 'v'.charCodeAt(0));
  vapcView.setUint8(5, 'a'.charCodeAt(0));
  vapcView.setUint8(6, 'p'.charCodeAt(0));
  vapcView.setUint8(7, 'c'.charCodeAt(0));
  const vapcData = new Uint8Array(vapcBoxBuffer, 8);
  vapcData.set(configBytes);
  
  const freeBoxBuffer = new ArrayBuffer(8);
  const freeView = new DataView(freeBoxBuffer);
  freeView.setUint32(0, 8, false);
  freeView.setUint8(4, 'f'.charCodeAt(0));
  freeView.setUint8(5, 'r'.charCodeAt(0));
  freeView.setUint8(6, 'e'.charCodeAt(0));
  freeView.setUint8(7, 'e'.charCodeAt(0));
  
  const originalUint8 = new Uint8Array(originalBuffer);
  const ftypSize = readUInt32BE(originalUint8, 0);
  
  const part1 = originalUint8.slice(0, ftypSize);
  const part2 = originalUint8.slice(ftypSize);
  
  const combinedSize = part1.length + vapcBoxSize + 8 + part2.length;
  const combinedBuffer = new ArrayBuffer(combinedSize);
  const combinedView = new Uint8Array(combinedBuffer);
  
  let offset = 0;
  combinedView.set(part1, offset);
  offset += part1.length;
  combinedView.set(new Uint8Array(vapcBoxBuffer), offset);
  offset += vapcBoxSize;
  combinedView.set(new Uint8Array(freeBoxBuffer), offset);
  offset += 8;
  combinedView.set(part2, offset);
  
  return combinedBuffer;
}

console.log('Testing vapc embedding...');

const goodFilePath = 'c:\\Users\\midoz\\Desktop\\apng-to-svga-converter\\0adfc939de919b3880927e1289313408.mp4';
const testOutputPath = 'c:\\Users\\midoz\\Desktop\\apng-to-svga-converter\\test-embedded.mp4';

const originalBuffer = fs.readFileSync(goodFilePath);
const originalUint8 = new Uint8Array(originalBuffer);

console.log('Original file structure:');
let offset = 0;
let extractedConfig = null;

while (offset < originalUint8.length - 8) {
  const size = readUInt32BE(originalUint8, offset);
  const type = originalUint8.toString('ascii', offset + 4, offset + 8);
  
  console.log(`Box: ${type} (${size} bytes) at offset ${offset}`);
  
  if (type === 'vapc') {
    const data = originalUint8.slice(offset + 8, offset + size);
    extractedConfig = JSON.parse(data.toString('utf8'));
    console.log('Extracted config:', extractedConfig);
  }
  
  offset += size;
  if (size === 0) break;
}

if (extractedConfig) {
  console.log('\nTesting embed function with extracted config...');
  // Create a clean original without vapc box by using part1+part2
  const ftypSize = readUInt32BE(new Uint8Array(originalBuffer), 0);
  
  let cleanOffset = ftypSize;
  let part2Start = cleanOffset;
  
  while (cleanOffset < originalUint8.length - 8) {
    const s = readUInt32BE(originalUint8, cleanOffset);
    const t = originalUint8.toString('ascii', cleanOffset + 4, cleanOffset + 8);
    if (t !== 'vapc' && t !== 'free') {
      part2Start = cleanOffset;
      break;
    }
    cleanOffset += s;
  }
  
  const cleanBuffer = new ArrayBuffer(ftypSize + (originalUint8.length - part2Start));
  const cleanView = new Uint8Array(cleanBuffer);
  cleanView.set(originalUint8.slice(0, ftypSize), 0);
  cleanView.set(originalUint8.slice(part2Start), ftypSize);
  
  const testResult = embedVAPCConfig(cleanBuffer, extractedConfig);
  fs.writeFileSync(testOutputPath, Buffer.from(testResult));
  console.log('Test output written to:', testOutputPath);
  console.log('Done!');
}
