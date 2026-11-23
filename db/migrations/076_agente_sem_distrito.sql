-- O distrito do agente passa a vir da rota. Só o supervisor guarda distritos no cadastro.
UPDATE acesso.usuario SET distritos = '{}', atualizado_em = now() WHERE perfil = 'agente' AND distritos <> '{}';
