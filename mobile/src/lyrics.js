// Reads the lyrics stored inside a song file: MP3 (ID3), M4A, FLAC, OGG and Opus
function lyricsFrom(buffer) {
  const b = new Uint8Array(buffer);
  const v = new DataView(buffer);
  const str = (at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const decode = (bytes, enc) => new TextDecoder(enc).decode(bytes);

  // FLAC and OGG keep "NAME=value" comments
  const comments = (c) => {
    const d = new DataView(c.buffer, c.byteOffset, c.byteLength);
    let at = 4 + d.getUint32(0, true);
    const count = d.getUint32(at, true);
    at += 4;
    for (let i = 0; i < count && at + 4 <= c.length; i++) {
      const n = d.getUint32(at, true);
      const m = /^(unsynced ?lyrics|lyrics)=([\s\S]*)/i.exec(decode(c.subarray(at + 4, at + 4 + n), 'utf-8'));
      if (m) return m[2];
      at += 4 + n;
    }
    return '';
  };

  if (str(0, 3) === 'ID3') {
    const ver = b[3];
    const safe = (at) => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3];
    const end = Math.min(b.length, 10 + safe(6));
    const head = ver === 2 ? 6 : 10;
    for (let at = 10; at + head < end && b[at];) {
      const id = str(at, ver === 2 ? 3 : 4);
      const size = ver === 2 ? (b[at + 3] << 16) | (b[at + 4] << 8) | b[at + 5] : ver === 4 ? safe(at + 4) : v.getUint32(at + 4);
      const data = b.subarray(at + head, at + head + size);
      if (['USLT', 'ULT', 'TXXX'].includes(id)) {
        const enc = data[0];
        const name = enc === 1 ? 'utf-16le' : enc === 2 ? 'utf-16be' : 'utf-8';
        const parts = decode(data.subarray(id === 'TXXX' ? 1 : 4), name).split('\0').map((p) => p.replace(/^\ufeff/, ''));
        if (parts[1] && (id !== 'TXXX' || /lyrics/i.test(parts[0]))) return parts[1];
      }
      at += head + size;
    }
  } else if (str(0, 4) === 'fLaC') {
    for (let at = 4; at + 4 < b.length;) {
      const size = v.getUint32(at) & 0xffffff;
      if ((b[at] & 127) === 4) return comments(b.subarray(at + 4, at + 4 + size));
      if (b[at] & 128) break;
      at += 4 + size;
    }
  } else if (str(0, 4) === 'OggS') {
    // glue the pages back into packets; the second packet holds the comments
    let packet = [], n = 0;
    for (let at = 0; str(at, 4) === 'OggS';) {
      const lens = b.subarray(at + 27, at + 27 + b[at + 26]);
      let p = at + 27 + lens.length;
      for (const len of lens) {
        for (let i = 0; i < len; i++) packet.push(b[p + i]);
        p += len;
        if (len < 255) {
          if (++n === 2) return comments(new Uint8Array(packet.slice(packet[0] === 3 ? 7 : 8)));
          packet = [];
        }
      }
      at = p;
    }
  } else if (str(4, 4) === 'ftyp') {
    const find = (from, to, path) => {
      for (let at = from; at + 8 <= to;) {
        const size = v.getUint32(at) || to - at;
        if (size < 8) break;
        if (str(at + 4, 4) === path[0]) {
          if (path.length === 1) return decode(b.subarray(at + 24, at + size), 'utf-8'); // skips the inner "data" box header
          return find(at + (path[0] === 'meta' ? 12 : 8), at + size, path.slice(1));
        }
        at += size;
      }
      return '';
    };
    return find(0, b.length, ['moov', 'udta', 'meta', 'ilst', '\u00a9lyr']);
  }
  return '';
}

function readLyrics(url) {
  return new Promise((done) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.onload = () => {
      try { done(lyricsFrom(x.response).replace(/\[\d+:[\d.]+\]/g, '').replace(/\r\n?/g, '\n').trim()); } catch { done(''); }
    };
    x.onerror = () => done('');
    x.send();
  });
}
