import JSZip from 'jszip';

export interface ValidationIssue {
  type: 'error' | 'warning' | 'info';
  path: string;
  message: string;
}

export interface SVGAValidationResult {
  isValid: boolean;
  errorsCount: number;
  warningsCount: number;
  issues: ValidationIssue[];
}

/**
 * Checks if a byte buffer contains the valid PNG file signature.
 */
function isValidPNGSignature(buffer: Uint8Array): boolean {
  if (buffer.length < 8) return false;
  return (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 && // corrected to 'G' ASCII (71)
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

// Correction of the signature:
function isRealPNGBytes(arr: Uint8Array): boolean {
  if (arr.length < 8) return false;
  return (
    arr[0] === 0x89 &&
    arr[1] === 0x50 &&
    arr[2] === 0x4e &&
    arr[3] === 0x47 && // 'G' in ASCII is 0x47 (71)
    arr[4] === 0x0d &&
    arr[5] === 0x0a &&
    arr[6] === 0x1a &&
    arr[7] === 0x0a
  );
}

/**
 * Validates a generated SVGA Blob using a lightweight ZIP parser.
 */
export async function validateSVGA(blob: Blob): Promise<SVGAValidationResult> {
  const issues: ValidationIssue[] = [];

  // Helper additions
  const addIssue = (type: 'error' | 'warning' | 'info', path: string, message: string) => {
    issues.push({ type, path, message });
  };

  try {
    // 1. Zip parsing validation
    const zip = new JSZip();
    let loadedZip: JSZip;
    try {
      const buffer = await blob.arrayBuffer();
      loadedZip = await zip.loadAsync(buffer);
    } catch (zipErr: any) {
      addIssue('error', 'zip', `Failed to read the file as a valid ZIP archive: ${zipErr.message || zipErr}`);
      return {
        isValid: false,
        errorsCount: 1,
        warningsCount: 0,
        issues,
      };
    }

    // 2. Format structure checking (Must contain movie.spec or movie.binary)
    const specFile = loadedZip.file('movie.spec');
    const binaryFile = loadedZip.file('movie.binary');

    if (!specFile && !binaryFile) {
      addIssue('error', 'root', 'The archive does not contain "movie.spec" (SVGA 1.x JSON) or "movie.binary" (SVGA 2.x ProtoBuf). This is not an SVGA file.');
      return {
        isValid: false,
        errorsCount: 1,
        warningsCount: 0,
        issues,
      };
    }

    // Handlers for v1 vs v2 files
    if (binaryFile) {
      addIssue('info', 'movie.binary', 'SVGA version 2.x binary sequence detected inside file structure. Fast validation checks completed.');
    }

    if (specFile) {
      addIssue('info', 'movie.spec', 'SVGA version 1.x movie.spec JSON detected. Running deep specs schema audits.');
      
      let specText = '';
      let spec: any = null;
      try {
        specText = await specFile.async('text');
      } catch (err: any) {
        addIssue('error', 'movie.spec', `Failed to extract the text content of movie.spec: ${err.message || err}`);
      }

      if (specText) {
        try {
          spec = JSON.parse(specText);
        } catch (jsonErr: any) {
          addIssue('error', 'movie.spec', `The "movie.spec" is not a valid JSON document: ${jsonErr.message || jsonErr}`);
        }
      }

      if (spec) {
        // A. Check version
        if (!spec.version) {
          addIssue('warning', 'movie.spec.version', 'Missing version tag inside movie.spec file. Defaults to "1.0".');
        } else if (typeof spec.version !== 'string') {
          addIssue('error', 'movie.spec.version', `Version tag must be a string. Detected: ${typeof spec.version}`);
        } else {
          addIssue('info', 'movie.spec.version', `SVGA version specification version: ${spec.version}`);
        }

        // B. Check movie properties
        if (!spec.movie) {
          addIssue('error', 'movie.spec.movie', 'movie.spec is missing the mandatory "movie" metadata declaration block.');
        } else {
          const m = spec.movie;
          if (m.width === undefined) addIssue('error', 'movie.spec.movie.width', 'Missing width in movie metadata.');
          else if (typeof m.width !== 'number' || m.width <= 0) addIssue('error', 'movie.spec.movie.width', `Movie width must be a positive number. Got: ${m.width}`);

          if (m.height === undefined) addIssue('error', 'movie.spec.movie.height', 'Missing height in movie metadata.');
          else if (typeof m.height !== 'number' || m.height <= 0) addIssue('error', 'movie.spec.movie.height', `Movie height must be a positive number. Got: ${m.height}`);

          if (m.fps === undefined) addIssue('error', 'movie.spec.movie.fps', 'Missing fps rate in movie metadata.');
          else if (typeof m.fps !== 'number' || m.fps <= 0) addIssue('error', 'movie.spec.movie.fps', `Movie FPS must be a positive integer. Got: ${m.fps}`);

          if (m.frames === undefined) addIssue('error', 'movie.spec.movie.frames', 'Missing frames length count in movie metadata.');
          else if (typeof m.frames !== 'number' || m.frames <= 0) addIssue('error', 'movie.spec.movie.frames', `Movie frames must be a positive integer. Got: ${m.frames}`);
        }

        // C. Check images
        if (!spec.images) {
          addIssue('error', 'movie.spec.images', 'Missing "images" mapping block in movie.spec.');
        } else if (typeof spec.images !== 'object') {
          addIssue('error', 'movie.spec.images', '"images" element must be a dictionary object.');
        } else {
          const keys = Object.keys(spec.images);
          addIssue('info', 'movie.spec.images', `Detected ${keys.length} serialized image keys in specs index.`);

          for (const imgKey of keys) {
            const fileName = spec.images[imgKey];
            if (typeof fileName !== 'string') {
              addIssue('error', `movie.spec.images.${imgKey}`, `Image file mapping must be a string path. Got: ${typeof fileName}`);
              continue;
            }

            // Verify zip contains the file
            const fileInZip = loadedZip.file(fileName);
            if (!fileInZip) {
              addIssue('error', `zip.file`, `Asset item "${fileName}" declared inside "images" is missing from the ZIP archive.`);
            } else {
              // Read bytes size, check PNG signatures
              try {
                const imgBytes = await fileInZip.async('uint8array');
                if (imgBytes.length === 0) {
                  addIssue('error', `zip.file.${fileName}`, `PNG asset file "${fileName}" inside zip has size of 0 bytes (corrupt file).`);
                } else if (!isRealPNGBytes(imgBytes)) {
                  addIssue(
                    'warning',
                    `zip.file.${fileName}`,
                    `The asset file "${fileName}" does not match the standard PNG header signature. Some players could reject this asset.`
                  );
                }
              } catch (readErr: any) {
                addIssue('error', `zip.file.${fileName}`, `Failed to read zip bytes of asset: ${readErr.message}`);
              }
            }
          }
        }

        // D. Check sprites
        if (!spec.sprites) {
          addIssue('error', 'movie.spec.sprites', 'Missing "sprites" list declarations block.');
        } else if (!Array.isArray(spec.sprites)) {
          addIssue('error', 'movie.spec.sprites', '"sprites" element must be an array of sprites layers.');
        } else {
          addIssue('info', 'movie.spec.sprites', `Found ${spec.sprites.length} sprite rendering layer sequences.`);
          
          spec.sprites.forEach((sprite: any, sIdx: number) => {
            const pathPrefix = `movie.spec.sprites[${sIdx}]`;
            
            if (!sprite.imageKey) {
              addIssue('error', `${pathPrefix}.imageKey`, `Sprite layer at index #${sIdx} lacks an "imageKey" locator.`);
            } else if (spec.images && !spec.images[sprite.imageKey]) {
              addIssue('warning', `${pathPrefix}.imageKey`, `Sprite imageKey "${sprite.imageKey}" is not referenced back inside the "images" dictionary.`);
            }

            if (!sprite.frames) {
              addIssue('error', `${pathPrefix}.frames`, `Sprite layer "${sprite.imageKey || sIdx}" has no frames animations listed.`);
            } else if (!Array.isArray(sprite.frames)) {
              addIssue('error', `${pathPrefix}.frames`, `Sprite frames must be an array structure. Got: ${typeof sprite.frames}`);
            } else {
              // Frame layout integrity audits
              const framesCount = sprite.frames.length;
              const movieFrameCount = spec.movie?.frames || 0;
              
              if (movieFrameCount > 0 && framesCount !== movieFrameCount) {
                addIssue(
                  'warning',
                  `${pathPrefix}.frames`,
                  `Sprite layer "${sprite.imageKey || sIdx}" has ${framesCount} frames, but the movie specs declares total ${movieFrameCount} frames. (Desync issue).`
                );
              }

              // Evaluate a sample frame to prevent spamming while assuring structure sanity
              const checkSampleIndices = [0, Math.floor(framesCount / 2), framesCount - 1].filter(
                (v) => v >= 0 && v < framesCount
              );

              checkSampleIndices.forEach((fIdx) => {
                const frame = sprite.frames[fIdx];
                const fPath = `${pathPrefix}.frames[${fIdx}]`;

                if (frame) {
                  // Alpha
                  if (frame.alpha === undefined) {
                    addIssue('warning', `${fPath}.alpha`, `Frame alpha is missing. Defaults to opaque (1.0).`);
                  } else if (typeof frame.alpha !== 'number') {
                    addIssue('error', `${fPath}.alpha`, `Frame alpha value must be a number. Got: ${typeof frame.alpha}`);
                  }
                  
                  // Layout Rect
                  if (!frame.layout) {
                    addIssue('error', `${fPath}.layout`, 'Frame is missing the "layout" rectangle definition.');
                  } else {
                    const l = frame.layout;
                    if (l.x === undefined || l.y === undefined || l.width === undefined || l.height === undefined) {
                      addIssue('error', `${fPath}.layout`, 'Layout is missing required parameters: x, y, width, or height.');
                    } else if (
                      typeof l.x !== 'number' ||
                      typeof l.y !== 'number' ||
                      typeof l.width !== 'number' ||
                      typeof l.height !== 'number'
                    ) {
                      addIssue('error', `${fPath}.layout`, 'Layout rect boundary properties must be numbers.');
                    }
                  }

                  // Transform Matrix
                  if (!frame.transform) {
                    addIssue('error', `${fPath}.transform`, 'Frame is missing the "transform" matrix details.');
                  } else {
                    const t = frame.transform;
                    if (
                      t.a === undefined ||
                      t.b === undefined ||
                      t.c === undefined ||
                      t.d === undefined ||
                      t.tx === undefined ||
                      t.ty === undefined
                    ) {
                      addIssue('error', `${fPath}.transform`, 'Transform is missing mandatory properties: a, b, c, d, tx, or ty.');
                    } else if (
                      typeof t.a !== 'number' ||
                      typeof t.b !== 'number' ||
                      typeof t.c !== 'number' ||
                      typeof t.d !== 'number' ||
                      typeof t.tx !== 'number' ||
                      typeof t.ty !== 'number'
                    ) {
                      addIssue('error', `${fPath}.transform`, 'Transform coordinate factors must be numbers.');
                    }
                  }
                }
              });
            }
          });
        }
      }
    }
  } catch (outerErr: any) {
    addIssue('error', 'unknown', `Unexpected parser exception while validating: ${outerErr.message || outerErr}`);
  }

  const errors = issues.filter((i) => i.type === 'error');
  const warnings = issues.filter((i) => i.type === 'warning');

  return {
    isValid: errors.length === 0,
    errorsCount: errors.length,
    warningsCount: warnings.length,
    issues,
  };
}
