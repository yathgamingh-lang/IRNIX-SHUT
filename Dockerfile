# IRNIX SHUT production container
FROM node:24.12-bookworm-slim
ENV NODE_ENV=production
ENV PORT=3000
ENV IRNIX_DATA_DIR=/var/data
WORKDIR /app
COPY package.json package-lock.json ./
# AI Studio ZIP changed package.json without refreshing package-lock.json.
# npm install reconciles the lockfile during the image build; npm ci would fail.
RUN npm install --include=dev --no-audit --no-fund
COPY . .
RUN npm install --prefix cli --include=dev --no-audit --no-fund \\
    && npm run build --prefix cli \\
    && npm run build
RUN mkdir -p /var/data && chown -R node:node /app /var/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "const p=process.env.PORT||3000;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
