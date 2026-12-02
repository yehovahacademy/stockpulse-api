import prisma from "../src/config/db.js";

async function main() {
  // add your seed data here
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
