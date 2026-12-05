# Monta o vídeo passo a passo da demonstração a partir das capturas de tela.
# Uso: python scripts/video-demonstracao.py <pasta_das_capturas> <saida.mp4>
# As capturas são lidas na ordem de CENAS (nome do arquivo contém o código da cena).
import os
import subprocess
import sys
import tempfile

FFMPEG = os.environ.get('FFMPEG', 'ffmpeg')
FONT = 'C\\:/Windows/Fonts/segoeuib.ttf'
FONT_REG = 'C\\:/Windows/Fonts/segoeui.ttf'
W, H, BAND = 1600, 1000, 120
SECS = 6

TITULO = ('RODOVAR CONECTA', 'Demonstração do fluxo completo', 'Comercial → Expedição → Monitoramento → Emissão → Monitoramento → Financeiro')
FIM = ('Avisos conferidos nas 13 etapas do frete', 'Cada setor é avisado na hora certa — do pedido do cliente à baixa do CT-e', 'Ambiente de demonstração: npm run demo · http://localhost:3005')

CENAS = [
    ('48s8hn', '1. Comercial', 'Cadastra o frete do cliente e envia para a Expedição'),
    ('nz273m', '2. Expedição', 'Assume, confere motorista e veículo e libera para o Monitoramento'),
    ('a8kx9w', '3. Fretes Ativos', 'O Monitoramento acompanha cada frete da coleta à entrega'),
    ('xyumvd', '4. MONITORA 2XR', 'Fila ao vivo com alertas, prioridade, chapa, munk e lembretes'),
    ('i2nphf', '5. Detalhe no 2XR', 'Motorista, rota, ligação e WhatsApp, programação do chapa e do munk'),
    ('jzfrji', '6. Agenda do 2XR', 'Chapa, munk e lembretes em ordem de horário — atrasados no topo'),
    ('yz3mjm', '7. Emissão de Documentos', 'Emite CT-e, MDF-e e CIOT; o Monitoramento é avisado para liberar a viagem'),
    ('d20u4d', '8. Financeiro', 'Adiantamento, saldo em até 48 h e canhoto pelo WhatsApp'),
    ('h1seht', '9. Painel TV', 'Galpão vê tudo em tempo real, inclusive chapa e munk programados'),
    ('ezgaj3', '10. Centro Logístico', 'Entradas, saídas, Mapa Vivo e transferências Salvador ⇄ Guarulhos'),
    ('ipuino', '11. Escritório do Gerente', 'Indicadores do dia e ocorrências para tratar'),
    ('bb6b97', '12. Motoristas Bloqueados', 'CPF e placa barrados automaticamente na contratação'),
    ('2en1f1', '13. Frota Rodovar', 'Veículos próprios, disponibilidade e manutenção'),
    ('rhx80k', '14. Autorizações de Coleta', 'Carro da Casa com aprovação e comprovante em PDF'),
    ('RHGRID', '15. RH · Gestão de Pessoas', 'Equipe com foto, indicadores e aniversariantes do mês'),
    ('RHFICHA', '16. Ficha do colaborador', 'CPF e telefone validados, endereço pelo CEP, contracheques digitais'),
]


def esc(t: str) -> str:
    return t.replace('\\', '\\\\').replace(':', '\\:').replace("'", "’").replace('%', '\\%')


def run(args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def card(path, lines):
    t, s1, s2 = (esc(x) for x in lines)
    vf = (
        f"drawbox=x=0:y=0:w={W}:h=8:color=0xFFD400@1:t=fill,"
        f"drawtext=fontfile='{FONT}':text='{t}':fontcolor=0xFFD400:fontsize=92:x=(w-text_w)/2:y=h/2-150,"
        f"drawtext=fontfile='{FONT}':text='{s1}':fontcolor=white:fontsize=48:x=(w-text_w)/2:y=h/2-10,"
        f"drawtext=fontfile='{FONT_REG}':text='{s2}':fontcolor=0xCBD5E1:fontsize=32:x=(w-text_w)/2:y=h/2+80,"
        f"fade=t=in:st=0:d=0.6,fade=t=out:st={SECS - 0.6}:d=0.6"
    )
    run([FFMPEG, '-y', '-f', 'lavfi', '-i', f'color=c=0x070B10:s={W}x{H + BAND}:d={SECS}:r=30', '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path])


def scene(path, img, titulo, legenda):
    t, l = esc(titulo), esc(legenda)
    vf = (
        # O zoom age só na imagem; a faixa da legenda entra depois, para não ser cortada
        f"scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=0x070B10,"
        f"zoompan=z='min(zoom+0.0004,1.04)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={SECS * 30}:s={W}x{H}:fps=30,"
        f"pad={W}:{H + BAND}:0:0:color=0x070B10,"
        f"drawbox=x=0:y={H}:w={W}:h=6:color=0xFFD400@1:t=fill,"
        f"drawtext=fontfile='{FONT}':text='{t}':fontcolor=0xFFD400:fontsize=40:x=40:y={H + 22},"
        f"drawtext=fontfile='{FONT_REG}':text='{l}':fontcolor=white:fontsize=32:x=40:y={H + 72},"
        f"fade=t=in:st=0:d=0.5,fade=t=out:st={SECS - 0.5}:d=0.5"
    )
    run([FFMPEG, '-y', '-loop', '1', '-i', img, '-t', str(SECS), '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', path])


def main():
    src, out = sys.argv[1], sys.argv[2]
    files = os.listdir(src)
    tmp = tempfile.mkdtemp(prefix='rodovar-video-')
    parts = [os.path.join(tmp, '00.mp4')]
    card(parts[0], TITULO)
    for i, (code, titulo, legenda) in enumerate(CENAS, 1):
        img = next((os.path.join(src, f) for f in files if code in f), None)
        if not img:
            print('sem captura para', code)
            continue
        p = os.path.join(tmp, f'{i:02d}.mp4')
        scene(p, img, titulo, legenda)
        parts.append(p)
        print('ok', titulo)
    fim = os.path.join(tmp, '99.mp4')
    card(fim, FIM)
    parts.append(fim)
    lst = os.path.join(tmp, 'lista.txt')
    with open(lst, 'w', encoding='utf-8') as f:
        f.write(''.join(f"file '{p}'\n" for p in parts))
    run([FFMPEG, '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', out])
    print('vídeo:', out)


if __name__ == '__main__':
    main()
