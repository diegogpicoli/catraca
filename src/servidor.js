import { criarApp } from './app.js';
import { pool } from './db.js';
import { migrar } from './migrar.js';
import { semear } from './seed.js';
import { iniciarGateway, pararGateway } from './gateway.js';

const PORT = Number(process.env.PORT ?? 3000);

// Início do container: migrações, seed e só então o servidor e o aplicador do gateway.
// Falha em qualquer etapa termina o processo com código diferente de 0 (o `up` falha).
async function iniciar() {
  const aplicadas = await migrar();
  console.log(`migrações aplicadas: ${aplicadas.length ? aplicadas.join(', ') : 'nenhuma nova'}`);
  const criadas = await semear();
  console.log(`seed: ${criadas.length ? `contas criadas: ${criadas.join(', ')}` : 'nada a criar'}`);
  const servidor = criarApp().listen(PORT, () => console.log(`Catraca ouvindo na porta ${PORT}`));
  iniciarGateway();
  const encerrar = () => {
    const gatewayParado = pararGateway();
    servidor.close(() => gatewayParado.then(() => pool.end()).then(() => process.exit(0)));
  };
  process.on('SIGTERM', encerrar);
  process.on('SIGINT', encerrar);
}

iniciar().catch((erro) => {
  console.error('falha ao iniciar:', erro);
  process.exit(1);
});
