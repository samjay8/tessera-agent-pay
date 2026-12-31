set -e
i=1
for f in 125 270 440 645 1002 1365 1560 1740; do
  npx remotion still src/index.ts Film stills/s$i.png --frame=$f --gl=angle >/dev/null 2>&1 && echo "s$i frame $f ok" || echo "s$i FAILED"
  i=$((i+1))
done
