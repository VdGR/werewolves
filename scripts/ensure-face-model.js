const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const MODEL_DIRECTORY = path.join(__dirname, "..", "models", "blazeface");
const files = [
  {
    name: "model.json",
    url: "https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/model.json?tfjs-format=file",
    sha256: "7b6bb6f35e5a7899232de51dda8bf514ef9664ca7ec58388c9fecc088c883b58",
  },
  {
    name: "group1-shard1of1.bin",
    url: "https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/group1-shard1of1.bin?tfjs-format=file",
    sha256: "60b481ab6c19352673cdb21e02e639f90883db1393ac52d07c7ea4e1e11cb2cd",
  },
];

function digest(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function validExistingFile(file) {
  try {
    return digest(await fs.readFile(path.join(MODEL_DIRECTORY, file.name))) === file.sha256;
  } catch {
    return false;
  }
}

async function ensureFile(file) {
  if (await validExistingFile(file)) return;
  const response = await fetch(file.url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Official model download failed (${response.status} for ${file.name}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (digest(data) !== file.sha256) {
    throw new Error(`Refusing ${file.name}: its SHA-256 does not match the pinned official model.`);
  }
  const temporaryPath = path.join(MODEL_DIRECTORY, `${file.name}.verified-download`);
  await fs.writeFile(temporaryPath, data, { mode: 0o644 });
  await fs.rename(temporaryPath, path.join(MODEL_DIRECTORY, file.name));
}

async function main() {
  await fs.mkdir(MODEL_DIRECTORY, { recursive: true });
  for (const file of files) await ensureFile(file);
  console.log("Verified offline BlazeFace model (TensorFlow Hub, SHA-256 pinned).");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
