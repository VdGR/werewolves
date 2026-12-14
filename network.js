const os = require("node:os");

const virtualInterfacePattern = /^(docker|br-|veth|virbr|vmnet|vboxnet|tailscale|tun|tap|wg|zt|podman|cni)/i;
const wifiInterfacePattern = /^(wl|wlan|wifi|wi-fi|airport)/i;
const ethernetInterfacePattern = /^(en|eth)/i;

function getNetworkCandidates(networkInterfaces, includeVirtual = false) {
  let interfaces = networkInterfaces;
  if (!interfaces) {
    try {
      interfaces = os.networkInterfaces();
    } catch {
      return [];
    }
  }

  const candidates = [];
  for (const [interfaceName, entries] of Object.entries(interfaces)) {
    for (const entry of entries || []) {
      if (!entry || entry.family !== "IPv4" || entry.internal) continue;
      const virtual = virtualInterfacePattern.test(interfaceName);
      if (virtual && !includeVirtual) continue;
      candidates.push({
        address: entry.address,
        interfaceName,
        kind: interfaceKind(interfaceName, virtual),
        score: interfaceScore(interfaceName, entry.address, virtual),
      });
    }
  }

  return candidates
    .filter((candidate, index, all) => all.findIndex((other) => other.address === candidate.address) === index)
    .sort((first, second) => second.score - first.score || first.interfaceName.localeCompare(second.interfaceName));
}

function interfaceKind(interfaceName, virtual = virtualInterfacePattern.test(interfaceName)) {
  if (virtual) return "virtual";
  if (wifiInterfacePattern.test(interfaceName)) return "Wi-Fi";
  if (ethernetInterfacePattern.test(interfaceName)) return "Ethernet";
  return "network";
}

function interfaceScore(interfaceName, address, virtual = virtualInterfacePattern.test(interfaceName)) {
  let score = virtual ? -100 : 10;
  if (wifiInterfacePattern.test(interfaceName)) score += 100;
  else if (ethernetInterfacePattern.test(interfaceName)) score += 70;

  if (address.startsWith("192.168.")) score += 30;
  else if (address.startsWith("10.")) score += 20;
  else if (isPrivate172Address(address)) score += 10;
  else score -= 20;
  return score;
}

function isPrivate172Address(address) {
  const match = /^172\.(\d+)\./.exec(address);
  if (!match) return false;
  const secondOctet = Number(match[1]);
  return secondOctet >= 16 && secondOctet <= 31;
}

module.exports = { getNetworkCandidates, interfaceKind, interfaceScore };
