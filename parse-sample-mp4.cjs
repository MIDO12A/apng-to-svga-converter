const fs = require('fs');

const filePath = 'c:\\Users\\midoz\\Desktop\\apng-to-svga-converter\\4 (1).mp4';
const buffer = fs.readFileSync(filePath);

console.log('Analyzing sample MP4 file...');

let offset = 0;
const boxList = [];

while (offset < buffer.length - 8) {
  const size = buffer.readUInt32BE(offset);
  const type = buffer.toString('ascii', offset + 4, offset + 8);
  
  boxList.push({ offset, size, type });
  
  console.log(`Box: type=${type}, size=${size}, offset=${offset}`);
  
  if (type === 'vapc') {
    console.log('\n✅ Found vapc box!');
    const vapcData = buffer.slice(offset + 8, offset + size);
    console.log('vapc box content:', vapcData.toString('utf8'));
  }
  
  if (size === 0) {
    offset = buffer.length;
  } else if (size === 1) {
    const largeSize = buffer.readBigUInt64BE(offset + 8);
    offset += Number(largeSize);
  } else {
    offset += size;
  }
}

console.log('\nAll boxes found:');
console.log(boxList.map(b => `${b.type} (${b.size} bytes)`).join(', '));
