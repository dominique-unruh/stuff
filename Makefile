DOCKER_TAG = registry.git.rwth-aachen.de/unruh/qis-server/unruh-stuff

.PHONY: docker_build docker_try docker_deploy check

check :
	npm run check

docker_build : Dockerfile
	docker build . -t "$(DOCKER_TAG)"

docker_try : docker_build
	mkdir -p tmp/stuff-db
	rm -rf tmp/stuff-db/3unruh@gmail.com
	cp -r ~/r/my-stuff tmp/stuff-db/3unruh@gmail.com
	@echo "App will be at http://localhost:9000/people/unruh/stuff/"
	docker run -it --env APPLICATION_SECRET=docker-try-secret-docker-try-secret-0123456789 -p 9000:9000 --mount "type=bind,src=$$PWD/tmp/stuff-db,dst=/opt/stuff-db" "$(DOCKER_TAG)"

docker_deploy : docker_build
	docker login registry.git.rwth-aachen.de
	docker push "$(DOCKER_TAG)"
	kubectl -n personal-unruh delete pod -l app=stuff
