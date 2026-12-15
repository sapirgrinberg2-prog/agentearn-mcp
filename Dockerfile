FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
EXPOSE 3000
CMD ["node", "bin/cli.js"]
