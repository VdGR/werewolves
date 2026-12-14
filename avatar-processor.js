const tf = require("@tensorflow/tfjs");
const blazeface = require("@tensorflow-models/blazeface");
const sharp = require("sharp");
const fs = require("node:fs");
const path = require("node:path");

const MAX_AVATAR_BYTES = 2_000_000;
const MAX_INPUT_PIXELS = 25_000_000;
const MODEL_DIRECTORY = path.join(__dirname, "models", "blazeface");

let modelPromise = null;
let modelWarningShown = false;

function parseAvatarDataUrl(value) {
  if (!value) return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(value));
  if (!match) throw new Error("Avatar image format is invalid.");

  const data = Buffer.from(match[2], "base64");
  if (data.length === 0 || data.length > MAX_AVATAR_BYTES) {
    throw new Error("Avatar image is too large.");
  }

  const isJpeg = match[1] === "jpeg" && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  const isPng = match[1] === "png" && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = match[1] === "webp" && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isJpeg && !isPng && !isWebp) throw new Error("Avatar image content is invalid.");
  return data;
}

async function getModel() {
  modelPromise ||= (async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(MODEL_DIRECTORY, "model.json"), "utf8"));
    const weights = fs.readFileSync(path.join(MODEL_DIRECTORY, "group1-shard1of1.bin"));
    const weightSpecs = manifest.weightsManifest.flatMap((group) => group.weights);
    const handler = {
      load: async () => ({
        modelTopology: manifest.modelTopology,
        weightSpecs,
        weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength),
        format: manifest.format,
        generatedBy: manifest.generatedBy,
        convertedBy: manifest.convertedBy,
        userDefinedMetadata: manifest.userDefinedMetadata,
      }),
    };
    return blazeface.load({ maxFaces: 8, scoreThreshold: 0.72, modelUrl: handler });
  })();
  return modelPromise;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function squareCropAroundFace(face, scaleX, scaleY, width, height) {
  const left = Number(face.topLeft[0]) * scaleX;
  const top = Number(face.topLeft[1]) * scaleY;
  const right = Number(face.bottomRight[0]) * scaleX;
  const bottom = Number(face.bottomRight[1]) * scaleY;
  const faceWidth = right - left;
  const faceHeight = bottom - top;
  const size = Math.min(width, height, Math.max(faceWidth * 2.35, faceHeight * 2.75, 96));
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2 + faceHeight * 0.2;
  return {
    left: Math.round(clamp(centerX - size / 2, 0, width - size)),
    top: Math.round(clamp(centerY - size / 2, 0, height - size)),
    width: Math.round(size),
    height: Math.round(size),
  };
}

function centeredSquare(width, height) {
  const size = Math.min(width, height);
  return {
    left: Math.round((width - size) / 2),
    top: Math.round((height - size) / 2),
    width: size,
    height: size,
  };
}

async function detectLargestFace(image) {
  const detection = await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const tensor = tf.tensor3d(new Uint8Array(detection.data), [detection.info.height, detection.info.width, 3], "int32");
  try {
    const model = await getModel();
    const faces = await model.estimateFaces(tensor, false, false, true);
    return {
      face: faces.sort((first, second) => {
        const firstArea = (first.bottomRight[0] - first.topLeft[0]) * (first.bottomRight[1] - first.topLeft[1]);
        const secondArea = (second.bottomRight[0] - second.topLeft[0]) * (second.bottomRight[1] - second.topLeft[1]);
        return secondArea - firstArea;
      })[0] || null,
      width: detection.info.width,
      height: detection.info.height,
    };
  } finally {
    tensor.dispose();
  }
}

async function processAvatarDataUrl(value) {
  const source = parseAvatarDataUrl(value);
  if (!source) return null;

  const oriented = await sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  const metadata = await sharp(oriented).metadata();
  if (!metadata.width || !metadata.height) throw new Error("Avatar dimensions are invalid.");

  let crop = centeredSquare(metadata.width, metadata.height);
  let cropMode = "center";
  try {
    const detected = await detectLargestFace(oriented);
    if (detected.face) {
      crop = squareCropAroundFace(
        detected.face,
        metadata.width / detected.width,
        metadata.height / detected.height,
        metadata.width,
        metadata.height
      );
      cropMode = "face";
    }
  } catch (error) {
    if (!modelWarningShown) {
      console.warn(`Face detection unavailable; using a center crop: ${error.message}`);
      modelWarningShown = true;
    }
  }

  const data = await sharp(oriented)
    .extract(crop)
    .resize(256, 256, { fit: "cover" })
    .modulate({ saturation: 0.82 })
    .linear(1.1, -8)
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();

  return { mimeType: "image/jpeg", data, cropMode };
}

module.exports = { processAvatarDataUrl, parseAvatarDataUrl, squareCropAroundFace };
