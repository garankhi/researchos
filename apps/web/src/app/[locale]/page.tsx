import { Box, Container, Grid, Heading } from '@chakra-ui/react';
import { getTranslations } from 'next-intl/server';
import { HomeSidebarGate } from './_components/home-sidebar-gate';
import { ResearchFeed } from './_components/research-feed';

export default async function Home() {
  const t = await getTranslations('home');

  return (
    <Box as="main" bg="home.background" flex="1">
      <Container
        maxW="64rem"
        px={{ base: '3', md: '4' }}
        py={{ base: '4', md: '8' }}
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Box minW="0">
            <ResearchFeed />
          </Box>
          <Box minW="0" hideBelow="lg">
            <HomeSidebarGate />
          </Box>
        </Grid>
      </Container>
    </Box>
  );
}
